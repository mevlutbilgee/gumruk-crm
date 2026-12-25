// ---------------------------------------------------------------------------
// Basit, bağımlılıksız reaktif veri deposu.
// MOCK modda veriler localStorage'da tutulur. Supabase'e geçişte bu dosyadaki
// `actions` nesnesi aynı imzalarla `supabaseRepository` üzerinden çalışacak
// şekilde değiştirilebilir (bkz. src/data/supabase.ts ve README).
// ---------------------------------------------------------------------------
import { useRef, useSyncExternalStore } from 'react';
import { DB_VERSION, createSeed, migrateV7, migrateV8 } from './seed';
import { migrateV10, migrateV11, migrateV12, migrateV9 } from './seedModules';
import type {
  Activity, AuditEntry, AutomationKind, Customer, Database, EmailAutomation, EmailCampaign, EmailLog, EmailTemplate, MessageAudience, Invoice, Lead, NotificationSettings, Payment, Permission, Receipt, Role,
  ServicePackage, Task, User, CompanySettings, BusinessCard, CertificateDef, CalendarEvent, Contact, DocTemplate, Employment, EntityRef, Job, JobComment, SalesDocument, StoredFile, WorkNote,
} from './types';
import { deleteBlobs } from '@/lib/fileStore';
import { DOC_EMAIL_CSS, documentPrintHtml } from '@/lib/documents';
import { addMonths, buildSchedule, today, uid } from '@/lib/utils';
import { buildDigest } from '@/lib/digest';
import { AUTOMATION_META, automationJobs, customerContext, makeHelpers, recipientsFor, renderTemplate, toEmailHtml, trimSent, validEmail } from '@/lib/messaging';
import { deliver, MAIL_LIVE, type OutgoingMail } from '@/lib/mailer';
import { ADMIN_PASSWORD_HASH, hashPassword, sessionToken } from '@/lib/auth';
import { STAGE_MAP, setCertificateRegistry, withJobTemplates } from '@/lib/constants';
import { findCertificates, registryNow, withListCertificates } from '@/lib/certRegistry';
import { ensurePrimaryContact, syncAllPrimaryContacts, type CompanyType } from '@/lib/contactSync';

/** Aday kaydını sertifika listeleriyle tamamlar; DİİB listesinde ise ön değerlendirme cevabı da dolar. */
const leadFromLists = <T extends Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>>(x: T): T => {
  const l = withListCertificates(x);
  return l !== x && l.certificates.includes('DIIB') && l.profile?.hasDiib === undefined ? { ...l, profile: { ...l.profile, hasDiib: true } } : l;
};

/** Firmanın yetkili kişisini Kişiler'e ekler/bağlar (bkz. contactSync). */
const syncContact = (type: CompanyType, co: Customer | Lead) => (db: Database) => ensurePrimaryContact(db, type, co).db;

const KEY = 'gumruk-crm-db';
const SESSION_KEY = 'gumruk-crm-session';

/** Eski kayıtlarda kod adıyla (contacted, payment_overdue …) yazılmış günlük metinlerini Türkçeleştirir. */
function localizeLogs(db: Database): Database {
  const activities = db.activities.map((a) => {
    const label = a.type === 'system' ? STAGE_MAP[a.content.match(/^Aşama değişti → (\w+)$/)?.[1] as Lead['stage']]?.label : undefined;
    return label ? { ...a, content: `Aşama değişti → ${label}` } : a;
  });
  const audit = db.audit.map((a) => {
    const m = a.entity === 'Otomatik bildirim' ? a.entityLabel.match(/^(\w+) (etkin|kapalı)$/) : null;
    const title = m && AUTOMATION_META[m[1] as EmailAutomation['id']]?.title;
    return title ? { ...a, entityLabel: `${title}: ${m[2]}` } : a;
  });
  return { ...db, activities, audit };
}

/** Eski sürüm veriyi güncel yapıya taşır; taşınamıyorsa null döner. */
export function upgradeDatabase(db: Database): Database | null {
  const next = migrate(db);
  return next && localizeLogs(next);
}
function migrate(db: Database): Database | null {
  if (db.version === DB_VERSION) return db;
  // v8: aday takip alanları + fatura/tahsilat (cari) kayıtları; mevcut veri korunur.
  // v10: kişiler, takvim, notlar, dosyalar, teklif/sözleşme, kartvizit, iş takibi
  // v11: sertifika tanımları ve iş türü şablonları
  // v12: kullanıcı bazlı sekme yetkileri
  // v13: yalnızca bakanlık belgeleri
  if (db.version === 12) return migrateV12(db);
  if (db.version === 11) return migrateV12(migrateV11(db));
  if (db.version === 10) return migrateV12(migrateV11(migrateV10(db)));
  if (db.version === 9) return migrateV12(migrateV11(migrateV10(migrateV9(db))));
  if (db.version === 8) return migrateV12(migrateV11(migrateV10(migrateV9(migrateV8(db)))));
  if (db.version === 7) return migrateV12(migrateV11(migrateV10(migrateV9(migrateV8(migrateV7(db))))));
  // v6 ve öncesi: hizmet kataloğu değişti; demo verisi yeniden üretilir.
  return null;
}

function load(): Database {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const db = upgradeDatabase(JSON.parse(raw) as Database); if (db) return db; }
  } catch { /* yoksay */ }
  return migrateV12(migrateV11(createSeed()));
}

let state: Database = load();
// Sürüm geçişi yapıldıysa hemen kaydet (her açılışta yeniden taşınmasın)
persist();
const listeners = new Set<() => void>();

function persist() {
  setCertificateRegistry(state.certificates);
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { window.dispatchEvent(new Event('crm-storage-full')); }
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

/** Excel'den içe aktarılabilen koleksiyonlar */
export type ImportColl = 'customers' | 'leads' | 'contacts' | 'events' | 'tasks' | 'jobs' | 'documents' | 'templates' | 'cards' | 'invoices' | 'receipts' | 'payments' | 'packages' | 'notes' | 'users';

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

const sameRef = (a: EntityRef | undefined, b: EntityRef) => !!a && a.type === b.type && a.id === b.id;

/** Silinen kayda bağlı modül verilerini temizler: kişiler firmadan ayrılır (firma adı kalır), dosyalar silinir. */
function detachEntity(ref: EntityRef): (db: Database) => Database {
  return (db) => {
    const gone = db.files.filter((f) => sameRef(f.owner, ref));
    if (gone.length) void deleteBlobs(gone.map((f) => f.id));
    const unlink = (e: Employment): Employment => (e.entityType === ref.type && e.entityId === ref.id ? { ...e, entityType: undefined, entityId: undefined } : e);
    return {
      ...db,
      contacts: db.contacts.map((c) => (c.employments.some((e) => e.entityType === ref.type && e.entityId === ref.id) ? { ...c, employments: c.employments.map(unlink) } : c)),
      files: db.files.filter((f) => !sameRef(f.owner, ref)),
      events: db.events.map((e) => (sameRef(e.related, ref) ? { ...e, related: undefined } : e)),
      notes: db.notes.map((n) => (sameRef(n.related, ref) ? { ...n, related: undefined } : n)),
      jobs: db.jobs.map((j) => (sameRef(j.related, ref) ? { ...j, related: undefined } : j)),
      documents: db.documents.map((d) => (sameRef(d.related, ref) ? { ...d, related: undefined } : d)),
    };
  };
}

/** Bir kayda bağlı modül verilerini başka bir kayda taşır (aday → müşteri dönüşümü). */
function relinkEntity(from: EntityRef, to: EntityRef): (db: Database) => Database {
  const move = <T extends { related?: EntityRef }>(x: T): T => (sameRef(x.related, from) ? { ...x, related: to } : x);
  return (db) => ({
    ...db,
    contacts: db.contacts.map((c) => ({
      ...c, employments: c.employments.map((e) => (e.entityType === from.type && e.entityId === from.id ? { ...e, entityType: to.type as 'customer', entityId: to.id } : e)),
    })),
    files: db.files.map((f) => (sameRef(f.owner, from) ? { ...f, owner: to } : f)),
    events: db.events.map(move), notes: db.notes.map(move), jobs: db.jobs.map(move), documents: db.documents.map(move),
  });
}

type Coll = 'contacts' | 'events' | 'notes' | 'files' | 'docTemplates' | 'documents' | 'cards' | 'jobs';
type Item<K extends Coll> = Database[K][number];

/** Genel ekle/güncelle: yeni kayıtlar listenin başına eklenir. */
function upsert<K extends Coll>(key: K, item: Item<K>): (db: Database) => Database {
  return (db) => {
    const list = db[key] as Item<K>[];
    const exists = list.some((x) => x.id === item.id);
    return { ...db, [key]: exists ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list] };
  };
}
function removeFrom<K extends Coll>(key: K, id: string): (db: Database) => Database {
  return (db) => ({ ...db, [key]: (db[key] as Item<K>[]).filter((x) => x.id !== id) });
}

/** Sıradaki belge/iş numarası: önek + yıl + sıra (örn. TKL-2026-0007) */
function nextNumber(prefix: string, existing: string[], withYear = true): string {
  const year = new Date().getFullYear();
  const head = withYear ? `${prefix}-${year}-` : `${prefix}-`;
  const max = existing.filter((n) => n.startsWith(head)).map((n) => parseInt(n.slice(head.length), 10) || 0).reduce((a, b) => Math.max(a, b), 0);
  return `${head}${String(max + 1).padStart(4, '0')}`;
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
    state = migrateV12(migrateV11(createSeed()));
    persist();
    listeners.forEach((l) => l());
  },

  // ---- Müşteriler ----
  saveCustomer(raw: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }, opts: { syncContact?: boolean } = {}): Customer {
    const input = withListCertificates(raw);
    const exists = input.id ? state.customers.find((c) => c.id === input.id) : undefined;
    const c: Customer = exists
      ? { ...exists, ...input, id: exists.id, updatedAt: now() }
      : { ...input, id: uid('c_'), createdAt: now(), updatedAt: now() };
    set(pipe(
      (db) => ({ ...db, customers: exists ? db.customers.map((x) => (x.id === c.id ? c : x)) : [c, ...db.customers] }),
      (db) => ({ ...db, payments: regenerateSchedule(db, c) }),
      (db) => exists ? db : ({ ...db, activities: [{ id: uid('a_'), entityType: 'customer', entityId: c.id, type: 'system', content: 'Müşteri kaydı oluşturuldu.', userId: me(), createdAt: now() }, ...db.activities] }),
      (db) => (opts.syncContact === false ? db : syncContact('customer', c)(db)),
      audit(exists ? 'update' : 'create', 'Müşteri', c.companyName),
    ));
    return c;
  },
  /** Toplu ekleme / içe aktarma: tek seferde yazar, her müşteri için ödeme planı üretir. */
  bulkAddCustomers(inputs: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>[], source: 'bulk' | 'import'): number {
    if (inputs.length === 0) return 0;
    const ts = now();
    const created: Customer[] = inputs.map((input) => ({ ...withListCertificates(input), id: uid('c_'), createdAt: ts, updatedAt: ts }));
    const note = source === 'import' ? 'Müşteri kaydı dosyadan içe aktarıldı.' : 'Müşteri kaydı toplu ekleme ile oluşturuldu.';
    set(pipe(
      (db) => ({ ...db, customers: [...created, ...db.customers] }),
      (db) => created.reduce((acc, c) => ({ ...acc, payments: regenerateSchedule(acc, c) }), db),
      (db) => ({ ...db, activities: [...created.map((c) => ({ id: uid('a_'), entityType: 'customer' as const, entityId: c.id, type: 'system' as const, content: note, userId: me(), createdAt: ts })), ...db.activities] }),
      (db) => created.reduce((acc, c) => syncContact('customer', c)(acc), db),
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
      detachEntity({ type: 'customer', id }),
      audit('delete', 'Müşteri', c?.companyName ?? id),
    ));
  },

  // ---- Adaylar ----
  saveLead(raw: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }, opts: { syncContact?: boolean } = {}): Lead {
    const input = leadFromLists(raw);
    const exists = input.id ? state.leads.find((l) => l.id === input.id) : undefined;
    const l: Lead = exists ? { ...exists, ...input, id: exists.id, updatedAt: now() } : { ...input, id: uid('l_'), createdAt: now(), updatedAt: now() };
    set(pipe(
      (db) => ({ ...db, leads: exists ? db.leads.map((x) => (x.id === l.id ? l : x)) : [l, ...db.leads] }),
      (db) => (opts.syncContact === false ? db : syncContact('lead', l)(db)),
      audit(exists ? 'update' : 'create', 'Aday', l.companyName),
    ));
    return l;
  },
  bulkAddLeads(inputs: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>[], source: 'bulk' | 'import'): number {
    if (inputs.length === 0) return 0;
    const ts = now();
    const created: Lead[] = inputs.map((input) => ({ ...leadFromLists(input), id: uid('l_'), createdAt: ts, updatedAt: ts }));
    set(pipe(
      (db) => ({ ...db, leads: [...created, ...db.leads] }),
      (db) => created.reduce((acc, l) => syncContact('lead', l)(acc), db),
      audit('create', 'Aday', `${created.length} potansiyel müşteri ${source === 'import' ? 'içe aktarıldı' : 'toplu eklendi'}`),
    ));
    return created.length;
  },
  moveLead(id: string, stage: Lead['stage'], probability: number) {
    const l = state.leads.find((x) => x.id === id);
    if (!l || l.stage === stage) return;
    set(pipe(
      (db) => ({ ...db, leads: db.leads.map((x) => (x.id === id ? { ...x, stage, probability, updatedAt: now() } : x)) }),
      (db) => ({ ...db, activities: [{ id: uid('a_'), entityType: 'lead', entityId: id, type: 'system', content: `Aşama değişti → ${STAGE_MAP[stage].label}`, userId: me(), createdAt: now() }, ...db.activities] }),
      audit('update', 'Aday', `${l.companyName}: ${STAGE_MAP[l.stage].label} → ${STAGE_MAP[stage].label}`),
    ));
  },
  deleteLead(id: string) {
    const l = state.leads.find((x) => x.id === id);
    set(pipe(
      (db) => ({ ...db, leads: db.leads.filter((x) => x.id !== id), activities: db.activities.filter((a) => !(a.entityType === 'lead' && a.entityId === id)) }),
      detachEntity({ type: 'lead', id }),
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
      email: l.email, phone: l.phone, city: l.city, district: l.district, taxNumber: l.taxNumber ?? '', taxOffice: l.taxOffice ?? '', startDate: T, status: 'active',
      ownerId: l.ownerId, tags: l.tags, certificates: l.certificates ?? [], notes: l.notes,
      address: l.address, website: l.website, mood: l.mood, social: l.social, location: l.location, emailOptOut: l.emailOptOut,
      subscriptions: l.interests.map((i) => {
        const pkg = state.packages.find((p) => p.id === i.packageId);
        return {
          id: uid('s_'), packageId: i.packageId, billingCycle: i.billingCycle, startDate: T,
          listPrice: pkg ? (i.billingCycle === 'monthly' ? pkg.monthlyPrice : pkg.yearlyPrice) : 0,
          discountType: i.discountType, discountValue: i.discountValue, active: true,
        };
      }),
    }, { syncContact: false });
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
      // Kişiler, dosyalar, etkinlikler, işler, teklifler ve notlar müşteriye taşınır
      relinkEntity({ type: 'lead', id }, { type: 'customer', id: c.id }),
      syncContact('customer', c),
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
  toggleChecklistItem(taskId: string, itemId: string) {
    set((db) => ({
      ...db,
      tasks: db.tasks.map((t) => {
        if (t.id !== taskId || !t.checklist) return t;
        const checklist = t.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c));
        // Tüm adımlar bitince görev de tamamlanır
        return { ...checklist.length && checklist.every((c) => c.done) ? { ...t, done: true } : t, checklist };
      }),
    }));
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
        html: `<p>Merhaba ${u.name},</p><p>${state.company.name} CRM paneline davet edildiniz. Erişebileceğiniz bölümler yöneticiniz tarafından belirlenmiştir.</p><p>Giriş için bağlantı: <a href="#">Panele git</a></p>`,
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


  // ---- Kişiler ----
  saveContact(input: Omit<Contact, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Contact {
    const exists = input.id ? state.contacts.find((x) => x.id === input.id) : undefined;
    const c: Contact = exists ? { ...exists, ...input, id: exists.id, updatedAt: now() } : { ...input, id: uid('ct_'), createdAt: now(), updatedAt: now() };
    set(pipe(upsert('contacts', c), audit(exists ? 'update' : 'create', 'Kişi', `${c.firstName} ${c.lastName}`.trim())));
    return c;
  },
  deleteContact(id: string) {
    const c = state.contacts.find((x) => x.id === id);
    set(pipe(removeFrom('contacts', id), detachEntity({ type: 'contact', id }),
      (db) => ({ ...db, cards: db.cards.map((k) => (k.contactId === id ? { ...k, contactId: undefined } : k)) }),
      audit('delete', 'Kişi', c ? `${c.firstName} ${c.lastName}` : id)));
  },
  /** Yetkilisi Kişiler'de olmayan firmaların yetkililerini ekler / mevcut kişilere bağlar. */
  syncCompanyContacts(): { created: number; linked: number } {
    const r = syncAllPrimaryContacts(state);
    if (r.created || r.linked) set(pipe(() => r.db, audit('create', 'Kişi', `${r.created} firma yetkilisi kişilere eklendi, ${r.linked} kişi firmaya bağlandı`)));
    return { created: r.created, linked: r.linked };
  },
  /** Kişi firma değiştirdi: mevcut görev(ler) bitiş tarihiyle kapatılır, yeni firma "güncel" olarak eklenir. */
  changeEmployer(contactId: string, next: Omit<Employment, 'id' | 'current'>, endDate = today()) {
    const c = state.contacts.find((x) => x.id === contactId);
    if (!c) return;
    const employments: Employment[] = [
      { ...next, id: uid('em_'), current: true, startDate: next.startDate || endDate },
      ...c.employments.map((e) => (e.current ? { ...e, current: false, endDate: e.endDate || endDate } : e)),
    ];
    set(pipe(upsert('contacts', { ...c, employments, updatedAt: now() }),
      audit('update', 'Kişi', `${c.firstName} ${c.lastName} → ${next.companyName}`)));
  },

  // ---- Takvim ----
  saveEvent(input: Omit<CalendarEvent, 'id' | 'createdAt' | 'createdBy'> & { id?: string }): CalendarEvent {
    const exists = input.id ? state.events.find((x) => x.id === input.id) : undefined;
    // Tarih/saat veya hatırlatma süresi değiştiyse hatırlatma yeniden gösterilsin
    const reset = exists && (exists.date !== input.date || exists.time !== input.time || exists.remindBefore !== input.remindBefore);
    const e: CalendarEvent = exists
      ? { ...exists, ...input, id: exists.id, remindedFor: reset ? [] : exists.remindedFor }
      : { ...input, id: uid('ev_'), createdAt: now(), createdBy: me() };
    set(pipe(upsert('events', e), audit(exists ? 'update' : 'create', 'Takvim', e.title)));
    return e;
  },
  deleteEvent(id: string) {
    const e = state.events.find((x) => x.id === id);
    set(pipe(removeFrom('events', id), audit('delete', 'Takvim', e?.title ?? id)));
  },
  toggleEvent(id: string) {
    set((db) => ({ ...db, events: db.events.map((e) => (e.id === id ? { ...e, done: !e.done } : e)) }));
  },
  /** Hatırlatma bu kullanıcıya gösterildi olarak işaretlenir (görev veya etkinlik). */
  markReminded(kind: 'event' | 'task', id: string, userId: string) {
    if (kind === 'event') set((db) => ({ ...db, events: db.events.map((e) => (e.id === id ? { ...e, remindedFor: [...new Set([...(e.remindedFor ?? []), userId])] } : e)) }));
    else set((db) => ({ ...db, tasks: db.tasks.map((t) => (t.id === id ? { ...t, remindAt: undefined } : t)) }));
  },

  // ---- Çalışma notları ----
  saveNote(input: Omit<WorkNote, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'> & { id?: string }): WorkNote {
    const exists = input.id ? state.notes.find((x) => x.id === input.id) : undefined;
    const n: WorkNote = exists ? { ...exists, ...input, id: exists.id, updatedBy: me(), updatedAt: now() } : { ...input, id: uid('n_'), createdBy: me(), createdAt: now(), updatedAt: now() };
    set(pipe(upsert('notes', n), audit(exists ? 'update' : 'create', 'Çalışma notu', n.title)));
    return n;
  },
  deleteNote(id: string) {
    const n = state.notes.find((x) => x.id === id);
    set(pipe(removeFrom('notes', id), detachEntity({ type: 'note', id }), audit('delete', 'Çalışma notu', n?.title ?? id)));
  },
  // ---- Excel'den içe aktarma (tüm modüller) ----
  /**
   * Excel'den gelen kayıtları tek seferde yazar: aynı kimlikli kayıt güncellenir, yeniler eklenir.
   * Müşteride ödeme planı yeniden üretilir, müşteri/adayda yetkili Kişiler'e eşitlenir; yeni işe/belgeye numara verilir.
   */
  importRecords<K extends ImportColl>(key: K, items: Database[K][number][], label: string): { created: number; updated: number } {
    if (!items.length) return { created: 0, updated: 0 };
    let created = 0, updated = 0;
    set(pipe(
      (db) => {
        const list = [...(db[key] as { id: string }[])];
        const index = new Map(list.map((x, i) => [x.id, i]));
        const fresh: { id: string }[] = [];
        for (const raw of items as { id: string }[]) {
          let item = raw as Database[K][number] & { id: string };
          if (key === 'customers') item = withListCertificates(item as unknown as Customer) as unknown as typeof item;
          if (key === 'leads') item = leadFromLists(item as unknown as Lead) as unknown as typeof item;
          if (key === 'jobs' && !(item as unknown as Job).code) {
            item = { ...item, code: nextNumber('İŞ', (list as unknown as Job[]).map((x) => x.code), false) };
          }
          if (key === 'documents' && !(item as unknown as SalesDocument).number) {
            const d = item as unknown as SalesDocument;
            item = { ...item, number: nextNumber(d.kind === 'proposal' ? 'TKL' : 'SZL', (list as unknown as SalesDocument[]).map((x) => x.number)) };
          }
          const at = index.get(item.id);
          if (at === undefined) { fresh.push(item); created++; (list as unknown as Job[]).push(item as unknown as Job); index.set(item.id, list.length - 1); }
          else { list[at] = item; updated++; }
        }
        // Yeni kayıtlar dosyadaki sırayla listenin başına
        const freshIds = new Set(fresh.map((x) => x.id));
        return { ...db, [key]: [...fresh, ...list.filter((x) => !freshIds.has(x.id))] };
      },
      (db) => {
        if (key === 'customers') return (items as unknown as Customer[]).reduce((acc, c) => syncContact('customer', c)({ ...acc, payments: regenerateSchedule(acc, c) }), db);
        if (key === 'leads') return (items as unknown as Lead[]).reduce((acc, l) => syncContact('lead', l)(acc), db);
        return db;
      },
      audit('import', label, `Excel: ${created} yeni, ${updated} güncellendi`),
    ));
    return { created, updated };
  },
  /** Excel'den sertifika tanımları (kod ile eşleşir) */
  importCertificates(defs: CertificateDef[]) {
    set(pipe((db) => {
      const list = [...db.certificates];
      for (const d of defs) { const i = list.findIndex((c) => c.code === d.code); if (i >= 0) list[i] = d; else list.push(d); }
      return { ...db, certificates: list };
    }, audit('import', 'Sertifika', `Excel: ${defs.length} sertifika`)));
  },

  // ---- Sertifika tanımları ----
  /** Yeni sertifika ekler ya da düzenler; kod değiştiyse firmalardaki kod da güncellenir. */
  saveCertificate(def: CertificateDef, oldCode?: string): { ok: boolean; error?: string } {
    const code = def.code.trim();
    if (!code || !def.short.trim()) return { ok: false, error: 'Kod ve kısa ad zorunludur.' };
    if (state.certificates.some((c) => c.code.toLocaleLowerCase('tr-TR') === code.toLocaleLowerCase('tr-TR') && c.code !== oldCode)) return { ok: false, error: `“${code}” kodlu sertifika zaten var.` };
    const next = { ...def, code, short: def.short.trim(), name: def.name.trim() || def.short.trim() };
    const rename = (list: string[]) => (oldCode && oldCode !== code ? list.map((x) => (x === oldCode ? code : x)) : list);
    set(pipe(
      (db) => ({
        ...db,
        certificates: oldCode && db.certificates.some((c) => c.code === oldCode) ? db.certificates.map((c) => (c.code === oldCode ? next : c)) : [...db.certificates, next],
        customers: oldCode && oldCode !== code ? db.customers.map((c) => ({ ...c, certificates: rename(c.certificates ?? []) })) : db.customers,
        leads: oldCode && oldCode !== code ? db.leads.map((l) => ({ ...l, certificates: rename(l.certificates ?? []) })) : db.leads,
      }),
      audit(oldCode ? 'update' : 'create', 'Sertifika', next.short),
    ));
    return { ok: true };
  },
  /** CRM'deki müşteri ve adaylara sertifika işareti ekler (sertifikalı firmalar listesinden). */
  /** Liste güncellendikten sonra VKN'si listede olan müşteri ve adayların kartına sertifikayı işler. */
  syncListCertificates(): number {
    const reg = registryNow();
    let n = 0;
    const fix = <T extends { companyName: string; taxNumber?: string; certificates: string[]; updatedAt: string }>(x: T): T => {
      const add = findCertificates(reg, x.taxNumber).filter((h) => h.by === 'tax' && !(x.certificates ?? []).includes(h.cert.code)).map((h) => h.cert.code);
      if (!add.length) return x;
      n++;
      return { ...x, certificates: [...(x.certificates ?? []), ...add], updatedAt: now() };
    };
    const customers = state.customers.map(fix), leads = state.leads.map(fix);
    if (n) set(pipe((db) => ({ ...db, customers, leads }), audit('update', 'Sertifika', `Listeden ${n} müşteri / aday kartına sertifika işlendi`)));
    return n;
  },
  markCertificate(code: string, customerIds: string[], leadIds: string[]) {
    const cs = new Set(customerIds), ls = new Set(leadIds);
    const add = <T extends { id: string; certificates: string[]; updatedAt: string }>(x: T, ids: Set<string>): T =>
      (ids.has(x.id) && !(x.certificates ?? []).includes(code) ? { ...x, certificates: [...(x.certificates ?? []), code], updatedAt: now() } : x);
    set(pipe(
      (db) => ({ ...db, customers: db.customers.map((c) => add(c, cs)), leads: db.leads.map((l) => add(l, ls)) }),
      audit('update', 'Sertifika', `${code}: ${cs.size + ls.size} firma işaretlendi`),
    ));
  },
  /** Sertifikayı siler; firmalardaki işaret de kaldırılır. */
  deleteCertificate(code: string) {
    const c = state.certificates.find((x) => x.code === code);
    set(pipe(
      (db) => ({
        ...db,
        certificates: db.certificates.filter((x) => x.code !== code),
        customers: db.customers.map((x) => ((x.certificates ?? []).includes(code) ? { ...x, certificates: x.certificates.filter((k) => k !== code) } : x)),
        leads: db.leads.map((x) => ((x.certificates ?? []).includes(code) ? { ...x, certificates: x.certificates.filter((k) => k !== code) } : x)),
      }),
      audit('delete', 'Sertifika', c?.short ?? code),
    ));
  },

  saveLists(lists: Database['lists']) {
    set(pipe((db) => ({ ...db, lists: withJobTemplates(lists) }), audit('settings', 'Listeler', 'İş türleri / not kategorileri güncellendi')));
  },

  // ---- Dosyalar (içerik fileStore'da) ----
  addFiles(files: StoredFile[]) {
    if (!files.length) return;
    set(pipe((db) => ({ ...db, files: [...files, ...db.files] }), audit('create', 'Dosya', files.length === 1 ? files[0].name : `${files.length} dosya yüklendi`)));
  },
  updateFile(id: string, patch: Partial<Pick<StoredFile, 'name' | 'description' | 'folder'>>) {
    set((db) => ({ ...db, files: db.files.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
  },
  deleteFile(id: string) {
    const f = state.files.find((x) => x.id === id);
    void deleteBlobs([id]);
    set(pipe(removeFrom('files', id),
      (db) => ({ ...db, cards: db.cards.map((k) => (k.fileIds.includes(id) ? { ...k, fileIds: k.fileIds.filter((x) => x !== id) } : k)) }),
      audit('delete', 'Dosya', f?.name ?? id)));
  },

  // ---- Teklif & sözleşme ----
  saveDocTemplate(input: Omit<DocTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): DocTemplate {
    const exists = input.id ? state.docTemplates.find((x) => x.id === input.id) : undefined;
    const t: DocTemplate = exists ? { ...exists, ...input, id: exists.id, updatedAt: now() } : { ...input, id: uid('dt_'), createdAt: now(), updatedAt: now() };
    set(pipe(upsert('docTemplates', t), audit(exists ? 'update' : 'create', 'Belge şablonu', t.name)));
    return t;
  },
  deleteDocTemplate(id: string) {
    const t = state.docTemplates.find((x) => x.id === id);
    set(pipe(removeFrom('docTemplates', id), audit('delete', 'Belge şablonu', t?.name ?? id)));
  },
  saveDocument(input: Omit<SalesDocument, 'id' | 'createdAt' | 'updatedAt' | 'number'> & { id?: string; number?: string }): SalesDocument {
    const exists = input.id ? state.documents.find((x) => x.id === input.id) : undefined;
    const prefix = input.kind === 'proposal' ? 'TKL' : 'SZL';
    const d: SalesDocument = exists
      ? { ...exists, ...input, id: exists.id, number: exists.number, updatedAt: now() }
      : { ...input, id: uid('doc_'), number: input.number || nextNumber(prefix, state.documents.map((x) => x.number)), createdAt: now(), updatedAt: now() };
    const label = d.kind === 'proposal' ? 'Teklif' : 'Sözleşme';
    set(pipe(upsert('documents', d), audit(exists ? 'update' : 'create', label, `${d.number} · ${d.partyName}`)));
    return d;
  },
  setDocumentStatus(id: string, status: SalesDocument['status']) {
    const d = state.documents.find((x) => x.id === id);
    if (!d) return;
    const label = d.kind === 'proposal' ? 'Teklif' : 'Sözleşme';
    const statusText: Record<SalesDocument['status'], string> = { draft: 'taslağa alındı', sent: 'gönderildi', accepted: 'kabul edildi', rejected: 'reddedildi', signed: 'imzalandı', cancelled: 'iptal edildi', expired: 'süresi doldu' };
    const act = d.related && (d.related.type === 'customer' || d.related.type === 'lead')
      ? [{ id: uid('a_'), entityType: d.related.type, entityId: d.related.id, type: 'note' as const, content: `${label} ${d.number} ${statusText[status]}.`, userId: me(), createdAt: now() }]
      : [];
    set(pipe(
      (db) => ({ ...db, documents: db.documents.map((x) => (x.id === id ? { ...x, status, sentAt: status === 'sent' ? now() : x.sentAt, updatedAt: now() } : x)), activities: [...act, ...db.activities] }),
      audit('update', label, `${d.number} ${statusText[status]}`),
    ));
  },
  /** Belgeyi e-posta gövdesinde gönderir (canlıda Worker üzerinden), kayda ve aktiviteye işler. */
  async sendDocumentEmail(id: string, to: string, message: string): Promise<{ ok: boolean; error?: string }> {
    const d = state.documents.find((x) => x.id === id);
    if (!d) return { ok: false, error: 'Belge bulunamadı' };
    const label = d.kind === 'proposal' ? 'Teklif' : 'Sözleşme';
    const subject = `${label} ${d.number} · ${d.title}`;
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>${DOC_EMAIL_CSS}</style></head><body style="background:#f1f5f9;padding:20px 10px">
<div style="max-width:760px;margin:auto"><div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#0f172a;margin-bottom:16px;white-space:pre-wrap">${message.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>
<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:24px">${documentPrintHtml(d, state.company)}</div></div></body></html>`;
    const [r] = await deliver([{ to, subject, html, text: `${message}\n\n${d.body}`, replyTo: state.company.email }]);
    set(pipe(
      (db) => ({ ...db, emails: [{ id: uid('e_'), to: [to], subject, html, kind: 'campaign' as const, status: r.simulated ? 'simulated' as const : r.ok ? 'sent' as const : 'failed' as const, error: r.error, createdAt: now() }, ...db.emails].slice(0, EMAIL_LOG_MAX) }),
      audit('email', label, `${d.number} → ${to}`),
    ));
    if (r.ok && (d.status === 'draft')) actions.setDocumentStatus(id, 'sent');
    else if (r.ok && d.related && (d.related.type === 'customer' || d.related.type === 'lead')) {
      actions.addActivity({ entityType: d.related.type, entityId: d.related.id, type: 'email', content: `${label} ${d.number} e-postayla gönderildi (${to}).` });
    }
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  },
  deleteDocument(id: string) {
    const d = state.documents.find((x) => x.id === id);
    set(pipe(removeFrom('documents', id), audit('delete', d?.kind === 'contract' ? 'Sözleşme' : 'Teklif', d?.number ?? id)));
  },

  // ---- Kartvizitler ----
  saveCard(input: Omit<BusinessCard, 'id' | 'createdAt' | 'createdBy'> & { id?: string }): BusinessCard {
    const exists = input.id ? state.cards.find((x) => x.id === input.id) : undefined;
    const k: BusinessCard = exists ? { ...exists, ...input, id: exists.id } : { ...input, id: uid('bc_'), createdBy: me(), createdAt: now() };
    set(pipe(upsert('cards', k), audit(exists ? 'update' : 'create', 'Kartvizit', k.fullName || k.company || 'Kartvizit')));
    return k;
  },
  deleteCard(id: string, withFiles = true) {
    const k = state.cards.find((x) => x.id === id);
    if (k && withFiles) void deleteBlobs(k.fileIds);
    set(pipe(removeFrom('cards', id),
      (db) => (k && withFiles ? { ...db, files: db.files.filter((f) => !k.fileIds.includes(f.id)) } : db),
      audit('delete', 'Kartvizit', k?.fullName ?? id)));
  },

  // ---- İş takibi ----
  saveJob(input: Omit<Job, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'code'> & { id?: string; code?: string }): Job {
    const exists = input.id ? state.jobs.find((x) => x.id === input.id) : undefined;
    const j: Job = exists
      ? { ...exists, ...input, id: exists.id, code: exists.code, updatedAt: now() }
      : { ...input, id: uid('job_'), code: input.code || nextNumber('İŞ', state.jobs.map((x) => x.code), false), createdBy: me(), createdAt: now(), updatedAt: now() };
    set(pipe(upsert('jobs', j), audit(exists ? 'update' : 'create', 'İş', `${j.code} · ${j.title}`)));
    return j;
  },
  deleteJob(id: string) {
    const j = state.jobs.find((x) => x.id === id);
    set(pipe(removeFrom('jobs', id), detachEntity({ type: 'job', id }), audit('delete', 'İş', j ? `${j.code} · ${j.title}` : id)));
  },
  toggleJobStep(jobId: string, stepId: string) {
    set((db) => ({
      ...db,
      jobs: db.jobs.map((j) => (j.id !== jobId ? j : {
        ...j, updatedAt: now(),
        steps: j.steps.map((s) => (s.id === stepId ? { ...s, done: !s.done, doneAt: !s.done ? now() : undefined } : s)),
      })),
    }));
  },
  addJobComment(jobId: string, text: string) {
    const c: JobComment = { id: uid('jc_'), userId: me(), text, createdAt: now() };
    set((db) => ({ ...db, jobs: db.jobs.map((j) => (j.id === jobId ? { ...j, comments: [...j.comments, c], updatedAt: now() } : j)) }));
  },
  deleteJobComment(jobId: string, commentId: string) {
    set((db) => ({ ...db, jobs: db.jobs.map((j) => (j.id === jobId ? { ...j, comments: j.comments.filter((c) => c.id !== commentId) } : j)) }));
  },

  /** Kişiye özel yetki. `undefined` verilirse kullanıcı yeniden rol yetkilerini kullanır. */
  setUserPermissions(userId: string, perms: Permission[] | undefined) {
    const u = state.users.find((x) => x.id === userId);
    if (!u || u.role === 'admin') return;
    set(pipe(
      (db) => ({ ...db, users: db.users.map((x) => (x.id === userId ? { ...x, permissions: perms } : x)) }),
      audit('settings', 'Yetki', `${u.name} için ${perms ? 'kişiye özel yetkiler tanımlandı' : 'rol yetkilerine dönüldü'}`),
    ));
  },
  /** Yedekten geri yükleme (dosya içerikleri ayrıca fileStore'a yazılır). */
  restoreDatabase(db: Database) {
    state = db;
    persist();
    listeners.forEach((l) => l());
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
      audit('settings', 'Otomatik bildirim', `${AUTOMATION_META[a.id].title}: ${a.enabled ? 'etkin' : 'kapalı'}`)));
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
  // Yönetici her şeye yetkili; kişiye özel yetki tanımlıysa rol yetkileri yerine o kullanılır
  const list = user ? (user.role === 'admin' ? null : user.permissions ?? perms[user.role] ?? []) : [];
  return {
    user,
    can: (p: Permission) => (list === null ? true : list.includes(p)),
  };
}
