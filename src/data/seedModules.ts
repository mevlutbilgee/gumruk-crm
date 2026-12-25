// ---------------------------------------------------------------------------
// v10 modülleri (kişiler, takvim, çalışma notları, dosyalar, teklif/sözleşme,
// kartvizit, iş takibi) için başlangıç verisi ve v9 → v10 geçişi.
// Geçiş mevcut veriyi korur: müşteri/aday yetkilileri "Kişiler"e taşınır.
// ---------------------------------------------------------------------------
import { expandPermissions, DEFAULT_CERTIFICATES, REMOVED_CERTIFICATES, DEFAULT_JOB_TYPES, DEFAULT_NOTE_CATEGORIES, NEW_MODULE_DEFAULTS, withJobTemplates } from '@/lib/constants';
import { addDays, today, uid } from '@/lib/utils';
import type { CalendarEvent, Contact, Database, DocTemplate, Job, Permission, Role, WorkNote } from './types';

export function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: parts[0] ?? '', lastName: '' };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] };
}

/** Müşteri ve adaylardaki yetkili bilgisinden kişi kartları üretir (aynı e-posta/ad tekrarlanmaz). */
export function contactsFromCompanies(db: Pick<Database, 'customers' | 'leads'>): Contact[] {
  const ts = new Date().toISOString();
  const seen = new Set<string>();
  const out: Contact[] = [];
  const add = (type: 'customer' | 'lead', id: string, companyName: string, name: string, title: string | undefined, email: string, phone: string, city: string, district: string | undefined, ownerId: string) => {
    const n = name.trim();
    if (!n || n === '-') return;
    const key = `${type}:${id}:${n.toLocaleLowerCase('tr')}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      id: uid('ct_'), ...splitName(n), kind: 'employee', email: email || undefined, phone: phone || undefined, city: city || undefined, district,
      employments: [{ id: uid('em_'), entityType: type, entityId: id, companyName, title: title || undefined, current: true }],
      tags: [], ownerId, createdAt: ts, updatedAt: ts,
    });
  };
  for (const c of db.customers) add('customer', c.id, c.companyName, c.contactName, c.contactTitle, c.email, c.phone, c.city, c.district, c.ownerId);
  // Müşteriye dönüşmüş adayların yetkilisi müşteride zaten var
  for (const l of db.leads) if (!l.convertedCustomerId) add('lead', l.id, l.companyName, l.contactName, l.contactTitle, l.email, l.phone, l.city, l.district, l.ownerId);
  return out;
}

export const DEFAULT_DOC_TEMPLATES: Omit<DocTemplate, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'dt_teklif', kind: 'proposal', name: 'Standart hizmet teklifi', title: '{{firmaAdi}} – Hizmet Teklifi',
    body: `Sayın {{yetkili}},

{{firmaAdi}} ile yaptığımız görüşme doğrultusunda talep ettiğiniz hizmetlere ilişkin teklifimizi bilgilerinize sunarız.

{{hizmetTablosu}}

**Teklif koşulları**
- Teklif {{gecerlilikTarihi}} tarihine kadar geçerlidir.
- Fiyatlara KDV dahil değildir; KDV ayrıca faturalandırılır.
- Hizmet bedelleri dönem başında peşin faturalandırılır.

Her türlü sorunuz için bizimle iletişime geçebilirsiniz.

Saygılarımızla,
{{temsilci}}
{{sirketAdi}} · {{sirketTelefon}}`,
  },
  {
    id: 'dt_sozlesme', kind: 'contract', name: 'Danışmanlık hizmet sözleşmesi', title: 'Hizmet Sözleşmesi – {{firmaAdi}}',
    body: `**1. TARAFLAR**
Bir tarafta {{sirketAdi}} (bundan sonra "Hizmet Veren"), diğer tarafta {{firmaAdi}} (bundan sonra "Müşteri") arasında aşağıdaki şartlarla işbu sözleşme akdedilmiştir.

**2. KONU**
Sözleşmenin konusu, Hizmet Veren tarafından Müşteri'ye aşağıda belirtilen gümrük ve dış ticaret danışmanlık hizmetlerinin sunulmasıdır.

{{hizmetTablosu}}

**3. SÜRE**
Sözleşme {{belgeTarihi}} tarihinde yürürlüğe girer ve bir (1) yıl süreyle geçerlidir. Taraflardan biri süre bitiminden 30 gün önce yazılı bildirimde bulunmadıkça aynı şartlarla yenilenir.

**4. ÜCRET VE ÖDEME**
Hizmet bedeli yukarıdaki tabloda belirtilmiştir. Bedeller fatura tarihinden itibaren 7 gün içinde ödenir.

**5. GİZLİLİK**
Taraflar, sözleşme kapsamında edindikleri ticari bilgileri gizli tutmayı kabul eder.

**6. UYUŞMAZLIK**
Bu sözleşmeden doğacak uyuşmazlıklarda {{il}} mahkemeleri ve icra daireleri yetkilidir.

Hizmet Veren: {{sirketAdi}}                Müşteri: {{firmaAdi}}
İmza:                                          İmza: {{yetkili}}`,
  },
];

export function docTemplatesSeed(): DocTemplate[] {
  const ts = new Date().toISOString();
  return DEFAULT_DOC_TEMPLATES.map((t) => ({ ...t, createdAt: ts, updatedAt: ts }));
}

function demoNotes(): WorkNote[] {
  const ts = new Date().toISOString();
  return [
    {
      id: 'n_teşvik', title: 'Yatırım teşvik belgesi başvuru kontrol listesi', category: 'Yatırım Teşvik', pinned: true, tags: ['E-TUYS', 'başvuru'],
      body: `Başvuru öncesi müşteriden istenecekler:
- Kapasite raporu (güncel)
- Yatırım yeri tapu / kira sözleşmesi
- Makine-teçhizat listesi (yerli / ithal ayrımı ile)
- Son yıl bilanço ve gelir tablosu

**Not:** E-TUYS üzerinden başvuruda elektronik imza yetkilisinin tanımlı olduğu kontrol edilmeli.`,
      createdBy: 'u_admin', createdAt: ts, updatedAt: ts,
    },
    {
      id: 'n_diib', title: 'DİİB kapatma sürecinde dikkat edilecekler', category: 'DİİB', tags: ['kapatma', 'süre uzatımı'],
      body: `- İhracat taahhüdünün süresi bitmeden en az 1 ay önce süre uzatımı değerlendirilmeli.
- Fire oranları ile ithal girdi miktarlarının tutarlılığı kontrol edilmeli.
- Kapatma başvurusunda ihracat beyannamelerinin belgeye bağlı olduğu teyit edilmeli.`,
      createdBy: 'u_manager', createdAt: ts, updatedAt: ts,
    },
    {
      id: 'n_mevzuat', title: 'Mevzuat görüşmesi – gümrük müdürlüğü', category: 'Mevzuat', tags: ['toplantı'],
      body: `Görüşmede konuşulanlar:
1. Yeni ithalat rejimi kararı ile gelen ek gümrük vergisi değişiklikleri.
2. Menşe ispat belgelerinde elektronik onay uygulaması.

Takip: müşterilere bilgilendirme e-postası gönderilecek.`,
      createdBy: 'u_admin', createdAt: ts, updatedAt: ts,
    },
  ];
}

function demoEvents(db: Pick<Database, 'customers' | 'leads'>): CalendarEvent[] {
  const T = today();
  const ts = new Date().toISOString();
  const c = db.customers; const l = db.leads.filter((x) => !['won', 'lost'].includes(x.stage));
  const ev = (i: number, d: number, time: string | undefined, kind: CalendarEvent['kind'], title: string, userIds: string[], related?: CalendarEvent['related'], extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
    id: `ev_demo_${i}`, title, kind, date: addDays(T, d), time, duration: time ? 60 : undefined, userIds, related, remindBefore: time ? 30 : undefined,
    createdBy: 'u_admin', createdAt: ts, ...extra,
  });
  const out: CalendarEvent[] = [];
  if (c[0]) out.push(ev(1, 0, '14:00', 'meeting', `${c[0].companyName} ile aylık değerlendirme`, ['u_admin', 'u_sales1'], { type: 'customer', id: c[0].id }, { location: 'Müşteri ofisi' }));
  if (l[0]) out.push(ev(2, 1, '10:30', 'visit', `${l[0].companyName} ziyareti`, ['u_sales1'], { type: 'lead', id: l[0].id }, { location: `${l[0].city}${l[0].district ? ` / ${l[0].district}` : ''}` }));
  if (l[1]) out.push(ev(3, 2, '11:00', 'call', `${l[1].companyName} teklif takibi`, ['u_sales2'], { type: 'lead', id: l[1].id }));
  out.push(ev(4, 3, undefined, 'deadline', 'DİİB süre uzatım başvuruları son gün', ['u_manager', 'u_admin']));
  out.push(ev(5, 5, '09:00', 'reminder', 'Haftalık ekip toplantısı gündemini paylaş', ['u_admin']));
  if (c[2]) out.push(ev(6, -2, '15:00', 'meeting', `${c[2].companyName} sözleşme yenileme`, ['u_manager'], { type: 'customer', id: c[2].id }, { done: true }));
  return out;
}

function demoJobs(db: Pick<Database, 'customers'>): Job[] {
  const T = today();
  const ts = new Date().toISOString();
  const c = db.customers;
  if (c.length < 3) return [];
  const step = (title: string, assigneeId: string, d: number, done = false) => ({ id: uid('js_'), title, assigneeId, dueDate: addDays(T, d), done, doneAt: done ? ts : undefined });
  return [
    {
      id: 'job_demo_1', code: 'İŞ-0001', title: 'DİİB başvurusu', type: 'DİİB', related: { type: 'customer', id: c[0].id }, status: 'in_progress', priority: 'high',
      ownerId: 'u_manager', memberIds: ['u_sales1', 'u_acc'], startDate: addDays(T, -10), dueDate: addDays(T, 20),
      fields: { 'Belge no': '', 'İthal girdi': 'Pamuk ipliği', 'İhracat taahhüdü': '$ 250.000' },
      steps: [step('Müşteriden evrak listesi alındı', 'u_sales1', -8, true), step('Kapasite raporu kontrolü', 'u_manager', -2, true), step('Başvuru dosyasının hazırlanması', 'u_sales1', 5), step('Bakanlığa başvuru', 'u_manager', 12)],
      comments: [{ id: uid('jc_'), userId: 'u_manager', text: 'Kapasite raporu güncel, başvuruya hazırlanabilir.', createdAt: ts }],
      createdBy: 'u_admin', createdAt: ts, updatedAt: ts,
    },
    {
      id: 'job_demo_2', code: 'İŞ-0002', title: 'Yatırım teşvik belgesi revizyonu', type: 'Yatırım Teşvik', related: { type: 'customer', id: c[1].id }, status: 'waiting', priority: 'medium',
      ownerId: 'u_admin', memberIds: ['u_sales2'], startDate: addDays(T, -20), dueDate: addDays(T, 10), fields: { 'Belge no': 'B-123456' },
      steps: [step('Makine listesi güncellemesi', 'u_sales2', -5, true), step('Bakanlık cevabı bekleniyor', 'u_admin', 7)],
      comments: [], createdBy: 'u_admin', createdAt: ts, updatedAt: ts,
    },
    {
      id: 'job_demo_3', code: 'İŞ-0003', title: 'YYS ön değerlendirme', type: 'YYS (AEO)', related: { type: 'customer', id: c[2].id }, status: 'new', priority: 'low',
      ownerId: 'u_sales1', memberIds: [], dueDate: addDays(T, 30), fields: {},
      steps: [step('Ön değerlendirme toplantısı', 'u_sales1', 4)], comments: [], createdBy: 'u_admin', createdAt: ts, updatedAt: ts,
    },
  ];
}

/** Yeni modüllerin alanları (yeni kurulum ve geçiş için ortak). */
export function modulesSeed(db: Pick<Database, 'customers' | 'leads'>, demo: boolean) {
  return {
    contacts: contactsFromCompanies(db),
    events: demo ? demoEvents(db) : [],
    notes: demo ? demoNotes() : [],
    files: [],
    docTemplates: docTemplatesSeed(),
    documents: [],
    cards: [],
    jobs: demo ? demoJobs(db) : [],
    lists: withJobTemplates({ jobTypes: [...DEFAULT_JOB_TYPES], noteCategories: [...DEFAULT_NOTE_CATEGORIES] }),
    certificates: DEFAULT_CERTIFICATES.map((c) => ({ ...c })),
  };
}

/** Rollere yeni modül yetkilerini ekler (yönetici zaten tam yetkili). */
export function withNewModulePermissions(rp: Record<Role, Permission[]>): Record<Role, Permission[]> {
  const out = { ...rp };
  for (const [role, perms] of Object.entries(NEW_MODULE_DEFAULTS) as [keyof typeof NEW_MODULE_DEFAULTS, Permission[]][]) {
    out[role] = [...new Set([...(out[role] ?? []), ...perms])];
  }
  return out;
}

/** v9 → v10: mevcut veri korunur; yetkililer kişilere taşınır, yeni modüller boş başlar (şablonlar hazır gelir). */
export function migrateV9(db: Database): Database {
  return { ...db, version: 10, ...modulesSeed(db, false), rolePermissions: withNewModulePermissions(db.rolePermissions) };
}

/** v12 → v13: sertifikalar bakanlığın gümrük/ihracat belgeleriyle sınırlanır. Kullanıcının eklediği tanımlar korunur. */
export function migrateV12(db: Database): Database {
  const gone = new Set(REMOVED_CERTIFICATES);
  const keep = <T extends { certificates: string[] }>(x: T): T => ((x.certificates ?? []).some((c) => gone.has(c)) ? { ...x, certificates: x.certificates.filter((c) => !gone.has(c)) } : x);
  const have = db.certificates ?? [];
  const std = new Set(DEFAULT_CERTIFICATES.map((c) => c.code));
  return {
    ...db, version: 13,
    // Adı elle değiştirilmiş tanıma dokunulmaz
    certificates: [...DEFAULT_CERTIFICATES.map((c) => { const old = have.find((x) => x.code === c.code); return old && old.short !== c.short ? old : { ...c }; }), ...have.filter((c) => !std.has(c.code) && !gone.has(c.code))],
    customers: db.customers.map(keep), leads: db.leads.map(keep),
  };
}

/** v11 → v12: yetkiler rolden bağımsız, kullanıcı bazında; her kullanıcıya kendi sekme yetkileri yazılır. */
export function migrateV11(db: Database): Database {
  const rolePermissions = Object.fromEntries((Object.entries(db.rolePermissions) as [Role, Permission[]][]).map(([r, l]) => [r, expandPermissions(l)])) as Record<Role, Permission[]>;
  return {
    ...db, version: 12, rolePermissions,
    users: db.users.map((u) => (u.role === 'admin' ? u : { ...u, permissions: expandPermissions(u.permissions ?? rolePermissions[u.role] ?? []) })),
  };
}

/** v10 → v11: sertifika tanımları veritabanına taşınır; iş türlerine Excel şablonları (DİİB revize, diğer işler) eklenir. */
export function migrateV10(db: Database): Database {
  return {
    ...db, version: 11,
    certificates: db.certificates?.length ? db.certificates : DEFAULT_CERTIFICATES.map((c) => ({ ...c })),
    lists: withJobTemplates(db.lists),
  };
}
