// ---------------------------------------------------------------------------
// Basit, bağımlılıksız reaktif veri deposu.
// MOCK modda veriler localStorage'da tutulur. Supabase'e geçişte bu dosyadaki
// `actions` nesnesi aynı imzalarla `supabaseRepository` üzerinden çalışacak
// şekilde değiştirilebilir (bkz. src/data/supabase.ts ve README).
// ---------------------------------------------------------------------------
import { useRef, useSyncExternalStore } from 'react';
import { DB_VERSION, createSeed, migrateV7, migrateV8 } from './seed';
import type {
  Activity, AuditEntry, AutomationKind, Customer, Database, EmailAutomation, EmailCampaign, EmailLog, EmailTemplate, MessageAudience, Invoice, Lead, NotificationSettings, Payment, Permission, Receipt, Role,
  ServicePackage, Task, User, CompanySettings,
} from './types';
import { addMonths, buildSchedule, today, uid } from '@/lib/utils';
import { buildDigest } from '@/lib/digest';
import { automationJobs, customerContext, makeHelpers, recipientsFor, renderTemplate, toEmailHtml, trimSent, validEmail } from '@/lib/messaging';
import { deliver, MAIL_LIVE, type OutgoingMail } from '@/lib/mailer';
import { ADMIN_PASSWORD_HASH, hashPassword, sessionToken } from '@/lib/auth';

const KEY = 'gumruk-crm-db';
const SESSION_KEY = 'gumruk-crm-session';

function load(): Database {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const db = JSON.parse(raw) as Database;
      if (db.version === DB_VERSION) return db;
      // v8: aday takip alanları + fatura/tahsilat (cari) kayıtları; mevcut veri korunur.
      if (db.version === 8) return migrateV8(db);
      if (db.version === 7) return migrateV8(migrateV7(db));
      // v6 ve öncesi: hizmet kataloğu değişti; demo verisi yeniden üretilir.
    }
  } catch { /* yoksay */ }
  return createSeed();
}

let state: Database = load();
// Sürüm geçişi yapıldıysa hemen kaydet (her açılışta yeniden taşınmasın)
persist();
const listeners = new Set<() => void>();

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* kota vb. */ }
}

function set(updater: (db: Database) => Database) {
  state = updater(state);
  persist();
  listeners.forEach((l) => l());
}

const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a); const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * Seçici tabanlı abonelik. Seçici yeni dizi/nesne döndürse bile sonuç sığ
 * karşılaştırmayla önbelleklenir; gereksiz render ve sonsuz döngü engellenir.
 */
export function useDb<T>(selector: (db: Database) => T): T {
  const cache = useRef<{ v: T } | null>(null);
  const get = () => {
    const v = selector(state);
    if (cache.current && shallowEqual(cache.current.v, v)) return cache.current.v;
    cache.current = { v };
    return v;
  };
  return useSyncExternalStore(subscribe, get);
}
export const getDb = () => state;

// ---------------- Oturum ----------------
const expectedHash = (u: User) => u.passwordHash ?? (u.id === 'u_admin' ? ADMIN_PASSWORD_HASH : '');

// Oturum "kullanıcıId.belirteç" olarak saklanır; açılışta belirteç doğrulanmadan oturum kabul edilmez.
let sessionUserId: string | null = null;
let sessionReady = false;
const sessionListeners = new Set<() => void>();
const notifySession = () => sessionListeners.forEach((l) => l());
(async () => {
  try {
    const [id, token] = (localStorage.getItem(SESSION_KEY) ?? '').split('.');
    const u = state.users.find((x) => x.id === id);
    const exp = u ? expectedHash(u) : '';
    if (u && exp && token && token === (await sessionToken(u.id, exp))) sessionUserId = u.id;
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* yoksay */ }
  sessionReady = true;
  notifySession();
})();
export function useSessionReady() {
  return useSyncExternalStore((cb) => { sessionListeners.add(cb); return () => { sessionListeners.delete(cb); }; }, () => sessionReady);
}
export function useSessionUser(): User | null {
  const id = useSyncExternalStore(
    (cb) => { sessionListeners.add(cb); listeners.add(cb); return () => { sessionListeners.delete(cb); listeners.delete(cb); }; },
    () => sessionUserId,
  );
  const users = useDb((d) => d.users);
  return users.find((u) => u.id === id && u.active) ?? null;
}
const me = () => sessionUserId ?? 'system';

function audit(action: AuditEntry['action'], entity: string, entityLabel: string): (db: Database) => Database {
  return (db) => ({
    ...db,
    audit: [{ id: uid('au_'), userId: me(), action, entity, entityLabel, createdAt: new Date().toISOString() }, ...db.audit].slice(0, 500),
  });
}
const pipe = (...fns: ((db: Database) => Database)[]) => (db: Database) => fns.reduce((acc, f) => f(acc), db);
const now = () => new Date().toISOString();

/** Müşteri kaydedildiğinde: ödenmemiş gelecek ödemeleri sil ve takvimi yeniden üret. */
function regenerateSchedule(db: Database, c: Customer): Payment[] {
  const T = today();
  const horizon = addMonths(T, 12);
  const kept = db.payments.filter((p) => p.customerId !== c.id || p.status === 'paid' || (p.dueDate < T && p.status === 'pending'));
  const existingKey = new Set(kept.filter((p) => p.customerId === c.id).map((p) => `${p.subscriptionId}|${p.dueDate}`));
  const fresh: Payment[] = [];
  if (c.status !== 'passive') {
    for (const s of c.subscriptions.filter((x) => x.active)) {
      for (const row of buildSchedule(c.id, s, horizon)) {
        if (row.dueDate < T) continue; // geçmiş dönemler yeniden üretilmez
        if (existingKey.has(`${s.id}|${row.dueDate}`)) continue;
        fresh.push({ ...row, id: uid('pay_'), status: 'pending' });
      }
    }
  }
  return [...kept, ...fresh];
}

const EMAIL_LOG_MAX = 1000;
let automationsRunning = false;

// ---------------- Aksiyonlar ----------------
export const actions = {
  async login(email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const fail = { ok: false as const, error: 'E-posta veya şifre hatalı.' };
    const user = state.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!user || !password) return fail;
    // Admin şifresi .env'deki özetten, diğer kullanıcılarınki admin'in panelden belirlediği özetten doğrulanır.
    const expected = expectedHash(user);
    if (!expected) return fail;
    if ((await hashPassword(user.email, password)) !== expected) return fail;
    if (!user.active) return { ok: false, error: 'Hesabınız pasif durumda. Yöneticinize başvurun.' };
    sessionUserId = user.id;
    const token = await sessionToken(user.id, expected);
    try { localStorage.setItem(SESSION_KEY, `${user.id}.${token}`); } catch { /* */ }
    set(pipe((db) => ({ ...db, users: db.users.map((u) => (u.id === user.id ? { ...u, lastLoginAt: now() } : u)) }), audit('login', 'Oturum', user.name)));
    notifySession();
    return { ok: true };
  },
  logout() {
    sessionUserId = null;
    try { localStorage.removeItem(SESSION_KEY); } catch { /* */ }
    notifySession();
    listeners.forEach((l) => l());
  },
  resetDemo() {
    state = createSeed();
    persist();
    listeners.forEach((l) => l());
  },

  // ---- Müşteriler ----
  saveCustomer(input: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Customer {
    const exists = input.id ? state.customers.find((c) => c.id === input.id) : undefined;
    const c: Customer = exists
      ? { ...exists, ...input, id: exists.id, updatedAt: now() }
      : { ...input, id: uid('c_'), createdAt: now(), updatedAt: now() };
    set(pipe(
      (db) => ({ ...db, customers: exists ? db.customers.map((x) => (x.id === c.id ? c : x)) : [c, ...db.customers] }),
      (db) => ({ ...db, payments: regenerateSchedule(db, c) }),
      (db) => exists ? db : ({ ...db, activities: [{ id: uid('a_'), entityType: 'customer', entityId: c.id, type: 'system', content: 'Müşteri kaydı oluşturuldu.', userId: me(), createdAt: now() }, ...db.activities] }),
      audit(exists ? 'update' : 'create', 'Müşteri', c.companyName),
    ));
    return c;
  },
  /** Toplu ekleme / içe aktarma: tek seferde yazar, her müşteri için ödeme planı üretir. */
  bulkAddCustomers(inputs: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>[], source: 'bulk' | 'import'): number {
    if (inputs.length === 0) return 0;
    const ts = now();
    const created: Customer[] = inputs.map((input) => ({ ...input, id: uid('c_'), createdAt: ts, updatedAt: ts }));
    const note = source === 'import' ? 'Müşteri kaydı dosyadan içe aktarıldı.' : 'Müşteri kaydı toplu ekleme ile oluşturuldu.';
    set(pipe(
      (db) => ({ ...db, customers: [...created, ...db.customers] }),
      (db) => created.reduce((acc, c) => ({ ...acc, payments: regenerateSchedule(acc, c) }), db),
      (db) => ({ ...db, activities: [...created.map((c) => ({ id: uid('a_'), entityType: 'customer' as const, entityId: c.id, type: 'system' as const, content: note, userId: me(), createdAt: ts })), ...db.activities] }),
      audit('create', 'Müşteri', `${created.length} müşteri ${source === 'import' ? 'içe aktarıldı' : 'toplu eklendi'}`),
    ));
    return created.length;
  },
  deleteCustomer(id: string) {
    const c = state.customers.find((x) => x.id === id);
    set(pipe(
      (db) => ({
        ...db,
        customers: db.customers.filter((x) => x.id !== id),
        payments: db.payments.filter((p) => p.customerId !== id),
        // Cari hareketler silinmez; alıcı adıyla eşleşmemiş cari olarak kalır
        invoices: db.invoices.map((x) => (x.customerId === id ? { ...x, customerId: undefined } : x)),
        receipts: db.receipts.map((x) => (x.customerId === id ? { ...x, customerId: undefined } : x)),
        activities: db.activities.filter((a) => !(a.entityType === 'customer' && a.entityId === id)),
        tasks: db.tasks.filter((t) => !(t.relatedType === 'customer' && t.relatedId === id)),
      }),
      audit('delete', 'Müşteri', c?.companyName ?? id),
    ));
  },

  // ---- Adaylar ----
  saveLead(input: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Lead {
    const exists = input.id ? state.leads.find((l) => l.id === input.id) : undefined;
    const l: Lead = exists ? { ...exists, ...input, id: exists.id, updatedAt: now() } : { ...input, id: uid('l_'), createdAt: now(), updatedAt: now() };
    set(pipe(
      (db) => ({ ...db, leads: exists ? db.leads.map((x) => (x.id === l.id ? l : x)) : [l, ...db.leads] }),
      audit(exists ? 'update' : 'create', 'Aday', l.companyName),
    ));
    return l;
  },
  bulkAddLeads(inputs: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>[], source: 'bulk' | 'import'): number {
    if (inputs.length === 0) return 0;
    const ts = now();
    const created: Lead[] = inputs.map((input) => ({ ...input, id: uid('l_'), createdAt: ts, updatedAt: ts }));
    set(pipe(
      (db) => ({ ...db, leads: [...created, ...db.leads] }),
      audit('create', 'Aday', `${created.length} potansiyel müşteri ${source === 'import' ? 'içe aktarıldı' : 'toplu eklendi'}`),
    ));
    return created.length;
  },
  moveLead(id: string, stage: Lead['stage'], probability: number) {
    const l = state.leads.find((x) => x.id === id);
    if (!l || l.stage === stage) return;
    set(pipe(
      (db) => ({ ...db, leads: db.leads.map((x) => (x.id === id ? { ...x, stage, probability, updatedAt: now() } : x)) }),
      (db) => ({ ...db, activities: [{ id: uid('a_'), entityType: 'lead', entityId: id, type: 'system', content: `Aşama değişti → ${stage}`, userId: me(), createdAt: now() }, ...db.activities] }),
      audit('update', 'Aday', `${l.companyName} aşaması güncellendi`),
    ));
  },
  deleteLead(id: string) {
    const l = state.leads.find((x) => x.id === id);
    set(pipe(
      (db) => ({ ...db, leads: db.leads.filter((x) => x.id !== id), activities: db.activities.filter((a) => !(a.entityType === 'lead' && a.entityId === id)) }),
      audit('delete', 'Aday', l?.companyName ?? id),
    ));
  },
  /** Adayı müşteriye dönüştürür: abonelikler ilgi duyulan paketlerden oluşturulur. */
  convertLead(id: string): Customer | null {
    const l = state.leads.find((x) => x.id === id);
    if (!l) return null;
    const T = today();
    const c = actions.saveCustomer({
      companyName: l.companyName, sector: l.sector, contactName: l.contactName, contactTitle: l.contactTitle,
      email: l.email, phone: l.phone, city: l.city, district: l.district, taxNumber: '', taxOffice: '', startDate: T, status: 'active',
      ownerId: l.ownerId, tags: l.tags, certificates: l.certificates ?? [], notes: l.notes,
      subscriptions: l.interests.map((i) => {
        const pkg = state.packages.find((p) => p.id === i.packageId);
        return {
          id: uid('s_'), packageId: i.packageId, billingCycle: i.billingCycle, startDate: T,
          listPrice: pkg ? (i.billingCycle === 'monthly' ? pkg.monthlyPrice : pkg.yearlyPrice) : 0,
          discountType: i.discountType, discountValue: i.discountValue, active: true,
        };
      }),
    });
    set(pipe(
      (db) => ({
        ...db,
        leads: db.leads.map((x) => (x.id === id ? { ...x, stage: 'won', probability: 100, convertedCustomerId: c.id, updatedAt: now() } : x)),
        // Aday geçmişi müşteri kartına da kopyalanır
        activities: [
          ...db.activities,
          ...db.activities.filter((a) => a.entityType === 'lead' && a.entityId === id)
            .map((a) => ({ ...a, id: uid('a_'), entityType: 'customer' as const, entityId: c.id })),
        ],
      }),
      audit('convert', 'Aday', `${l.companyName} müşteriye dönüştürüldü`),
    ));
    return c;
  },

  // ---- Aktivite ----
  addActivity(a: Omit<Activity, 'id' | 'createdAt' | 'userId'>) {
    set((db) => ({ ...db, activities: [{ ...a, id: uid('a_'), userId: me(), createdAt: now() }, ...db.activities] }));
  },
  deleteActivity(id: string) {
    set((db) => ({ ...db, activities: db.activities.filter((a) => a.id !== id) }));
  },

  // ---- Paketler ----
  savePackage(input: Omit<ServicePackage, 'id' | 'createdAt'> & { id?: string }) {
    const exists = input.id ? state.packages.find((p) => p.id === input.id) : undefined;
    const p: ServicePackage = exists ? { ...exists, ...input, id: exists.id } : { ...input, id: uid('p_'), createdAt: now() };
    set(pipe(
      (db) => ({ ...db, packages: exists ? db.packages.map((x) => (x.id === p.id ? p : x)) : [...db.packages, p] }),
      audit(exists ? 'update' : 'create', 'Paket', p.name),
    ));
  },
  /** İçe aktarma: kodu sistemde olan paketleri günceller, olmayanları ekler. */
  bulkUpsertPackages(inputs: (Omit<ServicePackage, 'id' | 'createdAt'> & { id?: string })[], source: 'bulk' | 'import'): { added: number; updated: number } {
    if (inputs.length === 0) return { added: 0, updated: 0 };
    const ts = now();
    const updates = new Map(inputs.filter((p) => p.id).map((p) => [p.id!, p]));
    const created: ServicePackage[] = inputs.filter((p) => !p.id).map((p) => ({ ...p, id: uid('p_'), createdAt: ts }));
    set(pipe(
      (db) => ({ ...db, packages: [...db.packages.map((x) => (updates.has(x.id) ? { ...x, ...updates.get(x.id)!, id: x.id, createdAt: x.createdAt } : x)), ...created] }),
      audit(updates.size ? 'update' : 'create', 'Paket', `${source === 'import' ? 'İçe aktarma' : 'Toplu ekleme'}: ${created.length} yeni, ${updates.size} güncellenen paket`),
    ));
    return { added: created.length, updated: updates.size };
  },
  deletePackage(id: string): { ok: boolean; error?: string } {
    const used = state.customers.some((c) => c.subscriptions.some((s) => s.packageId === id));
    if (used) return { ok: false, error: 'Bu paket müşterilerde kullanılıyor. Silmek yerine pasif yapabilirsiniz.' };
    const p = state.packages.find((x) => x.id === id);
    set(pipe((db) => ({ ...db, packages: db.packages.filter((x) => x.id !== id) }), audit('delete', 'Paket', p?.name ?? id)));
    return { ok: true };
  },

  // ---- Ödemeler ----
  markPaid(id: string, data: { method: Payment['method']; paidAt: string; invoiceNo?: string }, receiptAccount?: string) {
    const p = state.payments.find((x) => x.id === id);
    const c = state.customers.find((x) => x.id === p?.customerId);
    set(pipe(
      (db) => ({ ...db, payments: db.payments.map((x) => (x.id === id ? { ...x, status: 'paid', ...data } : x)) }),
      // İsteğe bağlı: tahsilatı cariye de işle
      (db) => (receiptAccount === undefined || !p || !c ? db : {
        ...db,
        receipts: [{ id: uid('rc_'), customerId: c.id, payerName: c.companyName, amount: p.amount, date: data.paidAt.slice(0, 10), account: receiptAccount || undefined, note: `Ödeme planı · ${p.periodLabel}`, createdAt: now() }, ...db.receipts],
      }),
      audit('payment', 'Ödeme', `${c?.companyName ?? ''} · ${p?.periodLabel ?? ''} tahsil edildi`),
    ));
  },
  markUnpaid(id: string) {
    set(pipe(
      (db) => ({ ...db, payments: db.payments.map((x) => (x.id === id ? { ...x, status: 'pending', paidAt: undefined, method: undefined, invoiceNo: undefined } : x)) }),
      audit('payment', 'Ödeme', 'Tahsilat geri alındı'),
    ));
  },

  // ---- Cari: faturalar & tahsilatlar ----
  saveInvoice(input: Omit<Invoice, 'id' | 'createdAt'> & { id?: string }) {
    const exists = input.id ? state.invoices.find((x) => x.id === input.id) : undefined;
    const inv: Invoice = exists ? { ...exists, ...input, id: exists.id } : { ...input, id: uid('inv_'), createdAt: now() };
    set(pipe(
      (db) => ({ ...db, invoices: exists ? db.invoices.map((x) => (x.id === inv.id ? inv : x)) : [inv, ...db.invoices] }),
      audit(exists ? 'update' : 'create', inv.kind === 'opening' ? 'Devir bakiyesi' : 'Fatura', `${inv.buyerName}${inv.invoiceNo ? ` · ${inv.invoiceNo}` : ''}`),
    ));
  },
  deleteInvoice(id: string) {
    const inv = state.invoices.find((x) => x.id === id);
    set(pipe((db) => ({ ...db, invoices: db.invoices.filter((x) => x.id !== id) }), audit('delete', 'Fatura', `${inv?.buyerName ?? ''} ${inv?.invoiceNo ?? ''}`)));
  },
  saveReceipt(input: Omit<Receipt, 'id' | 'createdAt'> & { id?: string }) {
    const exists = input.id ? state.receipts.find((x) => x.id === input.id) : undefined;
    const rc: Receipt = exists ? { ...exists, ...input, id: exists.id } : { ...input, id: uid('rc_'), createdAt: now() };
    set(pipe(
      (db) => ({ ...db, receipts: exists ? db.receipts.map((x) => (x.id === rc.id ? rc : x)) : [rc, ...db.receipts] }),
      audit(exists ? 'update' : 'payment', 'Tahsilat', `${rc.payerName} · ${rc.amount.toLocaleString('tr-TR')} ₺`),
    ));
  },
  deleteReceipt(id: string) {
    const rc = state.receipts.find((x) => x.id === id);
    set(pipe((db) => ({ ...db, receipts: db.receipts.filter((x) => x.id !== id) }), audit('delete', 'Tahsilat', rc?.payerName ?? id)));
  },
  bulkAddInvoices(inputs: Omit<Invoice, 'id' | 'createdAt'>[], source: 'bulk' | 'import'): number {
    if (inputs.length === 0) return 0;
    const ts = now();
    set(pipe(
      (db) => ({ ...db, invoices: [...inputs.map((x) => ({ ...x, id: uid('inv_'), createdAt: ts })), ...db.invoices] }),
      audit('import', 'Fatura', `${inputs.length} fatura ${source === 'import' ? 'içe aktarıldı' : 'toplu eklendi'}`),
    ));
    return inputs.length;
  },
  bulkAddReceipts(inputs: Omit<Receipt, 'id' | 'createdAt'>[], source: 'bulk' | 'import'): number {
    if (inputs.length === 0) return 0;
    const ts = now();
    set(pipe(
      (db) => ({ ...db, receipts: [...inputs.map((x) => ({ ...x, id: uid('rc_'), createdAt: ts })), ...db.receipts] }),
      audit('import', 'Tahsilat', `${inputs.length} tahsilat ${source === 'import' ? 'içe aktarıldı' : 'toplu eklendi'}`),
    ));
    return inputs.length;
  },
  /**
   * Eşleşmemiş bir cariyi müşteriye bağlar: hareketler müşteriye atanır, dosyalardaki
   * farklı yazımlar müşterinin "diğer adları"na eklenir; sonraki içe aktarmalar otomatik eşleşir.
   */
  linkAccount(customerId: string, invoiceIds: string[], receiptIds: string[], names: string[]) {
    const c = state.customers.find((x) => x.id === customerId);
    if (!c) return;
    const inv = new Set(invoiceIds); const rec = new Set(receiptIds);
    const aliases = [...new Set([...(c.aliases ?? []), ...names.filter((n) => n.trim() && n.trim() !== c.companyName)])];
    set(pipe(
      (db) => ({
        ...db,
        customers: db.customers.map((x) => (x.id === customerId ? { ...x, aliases, updatedAt: now() } : x)),
        invoices: db.invoices.map((x) => (inv.has(x.id) ? { ...x, customerId } : x)),
        receipts: db.receipts.map((x) => (rec.has(x.id) ? { ...x, customerId } : x)),
      }),
      audit('update', 'Cari', `${names[0] ?? ''} → ${c.companyName} carisine bağlandı`),
    ));
  },

  // ---- Görevler ----
  saveTask(input: Omit<Task, 'id' | 'createdAt' | 'createdBy'> & { id?: string }) {
    const exists = input.id ? state.tasks.find((t) => t.id === input.id) : undefined;
    const t: Task = exists ? { ...exists, ...input, id: exists.id } : { ...input, id: uid('t_'), createdAt: now(), createdBy: me() };
    set((db) => ({ ...db, tasks: exists ? db.tasks.map((x) => (x.id === t.id ? t : x)) : [t, ...db.tasks] }));
  },
  toggleTask(id: string) {
    set((db) => ({ ...db, tasks: db.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)) }));
  },
  deleteTask(id: string) {
    set((db) => ({ ...db, tasks: db.tasks.filter((t) => t.id !== id) }));
  },

  // ---- Kullanıcılar ----
  saveUser(input: Omit<User, 'id' | 'createdAt'> & { id?: string }): { ok: boolean; error?: string } {
    const email = input.email.trim().toLowerCase();
    if (state.users.some((u) => u.email.toLowerCase() === email && u.id !== input.id)) return { ok: false, error: 'Bu e-posta zaten kayıtlı.' };
    const exists = input.id ? state.users.find((u) => u.id === input.id) : undefined;
    if (exists && exists.role === 'admin' && (input.role !== 'admin' || !input.active)) {
      const admins = state.users.filter((u) => u.role === 'admin' && u.active);
      if (admins.length <= 1) return { ok: false, error: 'Sistemde en az bir aktif yönetici kalmalıdır.' };
    }
    const u: User = exists ? { ...exists, ...input, email } : { ...input, email, id: uid('u_'), createdAt: now() };
    if (exists && exists.email !== email) delete u.passwordHash; // özet e-posta ile tuzlandığı için yeniden belirlenmeli
    set(pipe(
      (db) => ({ ...db, users: exists ? db.users.map((x) => (x.id === u.id ? u : x)) : [...db.users, u] }),
      audit(exists ? 'update' : 'create', 'Kullanıcı', u.name),
    ));
    if (!exists) {
      actions.logEmail({
        to: [u.email], kind: 'invite', subject: `${state.company.name} CRM davetiyesi`,
        html: `<p>Merhaba ${u.name},</p><p>${state.company.name} CRM paneline <b>${u.role}</b> rolüyle davet edildiniz.</p><p>Giriş için bağlantı: <a href="#">Panele git</a></p>`,
      });
    }
    return { ok: true };
  },
  deleteUser(id: string): { ok: boolean; error?: string } {
    if (id === sessionUserId) return { ok: false, error: 'Kendi hesabınızı silemezsiniz.' };
    const u = state.users.find((x) => x.id === id);
    if (u?.role === 'admin' && state.users.filter((x) => x.role === 'admin' && x.active).length <= 1)
      return { ok: false, error: 'Son yönetici silinemez.' };
    const fallback = sessionUserId ?? 'u_admin';
    set(pipe(
      (db) => ({
        ...db,
        users: db.users.filter((x) => x.id !== id),
        customers: db.customers.map((c) => (c.ownerId === id ? { ...c, ownerId: fallback } : c)),
        leads: db.leads.map((l) => (l.ownerId === id ? { ...l, ownerId: fallback } : l)),
        tasks: db.tasks.map((t) => (t.assigneeId === id ? { ...t, assigneeId: fallback } : t)),
      }),
      audit('delete', 'Kullanıcı', u?.name ?? id),
    ));
    return { ok: true };
  },
  async setPassword(userId: string, password: string) {
    const u = state.users.find((x) => x.id === userId);
    if (!u) return;
    const passwordHash = await hashPassword(u.email, password);
    set(pipe(
      (db) => ({ ...db, users: db.users.map((x) => (x.id === userId ? { ...x, passwordHash } : x)) }),
      audit('settings', 'Kullanıcı', `${u.name} için şifre belirlendi`),
    ));
  },
  setRolePermissions(role: Role, perms: Permission[]) {
    if (role === 'admin') return; // admin her zaman tam yetkili
    set(pipe((db) => ({ ...db, rolePermissions: { ...db.rolePermissions, [role]: perms } }), audit('settings', 'Yetki', `${role} rol yetkileri güncellendi`)));
  },

  // ---- Ayarlar & Bildirimler ----
  saveNotification(n: NotificationSettings) {
    set(pipe((db) => ({ ...db, notification: n }), audit('settings', 'Bildirim', 'Bildirim ayarları güncellendi')));
  },
  saveCompany(c: CompanySettings) {
    set(pipe((db) => ({ ...db, company: c }), audit('settings', 'Firma', 'Firma bilgileri güncellendi')));
  },
  logEmail(e: Omit<EmailLog, 'id' | 'createdAt' | 'status'>) {
    set((db) => ({ ...db, emails: [{ ...e, id: uid('e_'), status: 'simulated' as const, createdAt: now() }, ...db.emails].slice(0, EMAIL_LOG_MAX) }));
  },

  // ---- E-posta şablonları ----
  saveTemplate(input: Omit<EmailTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): EmailTemplate {
    const exists = input.id ? state.templates.find((t) => t.id === input.id) : undefined;
    const t: EmailTemplate = exists ? { ...exists, ...input, id: exists.id, updatedAt: now() } : { ...input, id: uid('tpl_'), createdAt: now(), updatedAt: now() };
    set(pipe((db) => ({ ...db, templates: exists ? db.templates.map((x) => (x.id === t.id ? t : x)) : [...db.templates, t] }),
      audit(exists ? 'update' : 'create', 'E-posta şablonu', t.name)));
    return t;
  },
  deleteTemplate(id: string) {
    const t = state.templates.find((x) => x.id === id);
    set(pipe((db) => ({ ...db, templates: db.templates.filter((x) => x.id !== id) }), audit('delete', 'E-posta şablonu', t?.name ?? id)));
  },

  /**
   * Toplu bilgilendirme e-postası: seçilen her alıcıya kendi bilgileriyle doldurulmuş
   * AYRI bir e-posta gönderilir (ortak alıcı / CC yok). Alıcının kartına aktivite düşer.
   */
  async sendCampaign(
    input: { audience: MessageAudience; ids: string[]; subject: string; body: string },
    onProgress?: (done: number, total: number) => void,
  ): Promise<EmailCampaign> {
    const pool = new Map(recipientsFor(state, input.audience).map((r) => [r.id, r]));
    const list = input.ids.map((id) => pool.get(id)).filter((r): r is NonNullable<typeof r> => !!r && validEmail(r.email) && !r.optOut);
    const rendered = list.map((r) => {
      const subject = renderTemplate(input.subject, r.ctx).text.replace(/\s+/g, ' ').trim();
      const text = renderTemplate(input.body, r.ctx).text;
      return { r, subject, text };
    });
    const mails: OutgoingMail[] = rendered.map((x) => ({ to: x.r.email, subject: x.subject, text: x.text, html: toEmailHtml(x.text, state.company), replyTo: state.company.email }));
    const results = await deliver(mails, onProgress);
    const sentCount = results.filter((x) => x.ok).length;
    const failedCount = results.length - sentCount;
    const c: EmailCampaign = {
      id: uid('cmp_'), subject: input.subject, body: input.body, audience: input.audience, recipientCount: list.length, sentCount, failedCount,
      status: !MAIL_LIVE ? 'simulated' : failedCount === 0 ? 'sent' : sentCount === 0 ? 'failed' : 'partial', createdBy: me(), createdAt: now(),
    };
    const ts = now();
    const logs: EmailLog[] = rendered.map((x, i) => ({
      id: uid('e_'), to: [x.r.email], subject: x.subject, text: x.text, kind: 'campaign', campaignId: c.id,
      status: results[i].simulated ? 'simulated' : results[i].ok ? 'sent' : 'failed', error: results[i].error,
      entityType: x.r.entityType, entityId: x.r.id, createdAt: ts,
    }));
    const acts: Activity[] = rendered.filter((_, i) => results[i].ok).map((x) => ({
      id: uid('a_'), entityType: x.r.entityType, entityId: x.r.id, type: 'email', userId: me(), createdAt: ts,
      content: `Toplu e-posta gönderildi: “${x.subject}” (${x.r.email})`,
    }));
    set(pipe((db) => ({
      ...db, campaigns: [c, ...db.campaigns].slice(0, 200), emails: [...logs, ...db.emails].slice(0, EMAIL_LOG_MAX), activities: [...acts, ...db.activities],
    }), audit('email', 'Toplu e-posta', `${input.subject} · ${sentCount}/${list.length} alıcı`)));
    return c;
  },

  // ---- Otomatik bildirimler ----
  saveAutomation(a: EmailAutomation) {
    const prev = state.automations.find((x) => x.id === a.id);
    const next: EmailAutomation = { ...a, enabledAt: a.enabled && !prev?.enabled ? now() : a.enabledAt };
    set(pipe((db) => ({ ...db, automations: db.automations.map((x) => (x.id === a.id ? next : x)) }),
      audit('settings', 'Otomatik bildirim', `${a.id} ${a.enabled ? 'etkin' : 'kapalı'}`)));
  },
  /**
   * Etkin kuralların bugün göndermesi gereken e-postalarını gönderir. Aynı iş (ödeme, fatura,
   * ay) için ikinci kez gönderilmez. Demo modda uygulama açılışında; canlıda Worker cron'unda çalışır.
   */
  async runAutomations(only?: AutomationKind): Promise<{ sent: number; failed: number }> {
    if (automationsRunning) return { sent: 0, failed: 0 };
    automationsRunning = true;
    try {
      let sent = 0; let failed = 0;
      const h = makeHelpers(state);
      for (const a of state.automations) {
        if (only ? a.id !== only : !a.enabled) continue;
        const jobs = automationJobs(state, a).filter((j) => validEmail(j.customer.email));
        if (jobs.length === 0) { set((db) => ({ ...db, automations: db.automations.map((x) => (x.id === a.id ? { ...x, lastRunAt: now() } : x)) })); continue; }
        const rendered = jobs.map((j) => {
          const ctx = customerContext(j.customer, h, j.extra);
          return { j, subject: renderTemplate(a.subject, ctx).text.replace(/\s+/g, ' ').trim(), text: renderTemplate(a.body, ctx).text };
        });
        const results = await deliver(rendered.map((x) => ({ to: x.j.customer.email.trim(), subject: x.subject, text: x.text, html: toEmailHtml(x.text, state.company), replyTo: state.company.email })));
        const ts = now();
        const okKeys = rendered.filter((_, i) => results[i].ok).map((x) => x.j.key);
        sent += okKeys.length; failed += results.length - okKeys.length;
        const logs: EmailLog[] = rendered.map((x, i) => ({
          id: uid('e_'), to: [x.j.customer.email.trim()], subject: x.subject, text: x.text, kind: 'automation', automationId: a.id,
          status: results[i].simulated ? 'simulated' : results[i].ok ? 'sent' : 'failed', error: results[i].error,
          entityType: 'customer', entityId: x.j.customer.id, createdAt: ts,
        }));
        const acts: Activity[] = rendered.filter((_, i) => results[i].ok).map((x) => ({
          id: uid('a_'), entityType: 'customer', entityId: x.j.customer.id, type: 'email', userId: 'system', createdAt: ts,
          content: `Otomatik e-posta: “${x.subject}”`,
        }));
        set((db) => ({
          ...db,
          automations: db.automations.map((x) => (x.id === a.id ? { ...x, lastRunAt: ts, sent: trimSent([...x.sent, ...okKeys]) } : x)),
          emails: [...logs, ...db.emails].slice(0, EMAIL_LOG_MAX),
          activities: [...acts, ...db.activities],
        }));
      }
      return { sent, failed };
    } finally {
      automationsRunning = false;
    }
  },
  /** Ödeme özet e-postasını oluşturur ve (mock modda) e-posta kaydına yazar. */
  sendDigest(kind: 'digest' | 'test' = 'digest') {
    const d = buildDigest(state);
    actions.logEmail({ to: state.notification.recipients, subject: d.subject, html: d.html, kind });
    set(pipe((db) => ({ ...db, notification: { ...db.notification, lastDigestAt: now() } }), audit('email', 'Bildirim', d.subject)));
  },
  /**
   * Zamanlayıcı simülasyonu: Uygulama açıldığında, ayarlara göre bugün özet
   * gönderilmesi gerekiyorsa gönderir. Prod'da bu işi Cloudflare Worker cron'u yapar.
   */
  runScheduler() {
    void actions.runAutomations();
    const n = state.notification;
    if (!n.enabled || n.recipients.length === 0) return;
    const T = new Date();
    if (T.getHours() < n.sendHour) return;
    const last = n.lastDigestAt ? new Date(n.lastDigestAt) : null;
    const sameDay = last && last.toDateString() === T.toDateString();
    if (sameDay) return;
    if (n.frequency === 'weekly' && T.getDay() !== 1) return;
    if (n.frequency === 'monthly' && T.getDate() !== n.monthlyDay) return;
    actions.sendDigest('digest');
  },
};

// Yetki kontrolü
export function usePermissions() {
  const user = useSessionUser();
  const perms = useDb((d) => d.rolePermissions);
  const list = user ? (user.role === 'admin' ? null : perms[user.role] ?? []) : [];
  return {
    user,
    can: (p: Permission) => (list === null ? true : list.includes(p)),
  };
}
