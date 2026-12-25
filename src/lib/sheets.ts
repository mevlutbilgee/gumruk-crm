// ---------------------------------------------------------------------------
// Excel ↔ CRM: menüdeki her başlık için bir Excel sayfası.
// Aynı sütunlar hem dışa aktarmada hem içe aktarmada kullanılır; böylece dosya
// indirilip Excel'de düzenlenir ve geri yüklenince kayıtlar güncellenir.
// Eşleştirme "Kayıt No" (ya da Kod / Fatura No / İş No) sütunuyla yapılır; boşsa yeni kayıt açılır.
// ---------------------------------------------------------------------------
import type { CellValue } from 'exceljs';
import type { Database, EntityRef, Permission } from '@/data/types';
import { getDb, type ImportColl } from '@/data/store';
import {
  CERT_GROUPS, CONTACT_KINDS, CUSTOMER_STATUS, CYCLE_LABELS, DOC_STATUS, EVENT_KINDS, LEAD_SOURCES, LEAD_STAGES, MOODS, PAYMENT_METHODS, PRIORITY, permissionsToText, textToPermissions,
} from './constants';
import { buildAccounts } from './finance';
import { parseFlexibleDate, parseFlexibleNumber } from './bulk';
import { buildJobSheet, findCompany, foldKey, planJobImport, sameRecord } from './jobSheets';
export { sameRecord };
import { holdersSheet, planHolders, registryNow, saveHolders } from './certRegistry';
import { today, uid } from './utils';

export type Cell = string | number | Date | null | undefined;
export type Row = Record<string, string>;
export interface SheetData { headers: string[]; rows: Cell[][]; dateCols?: number[]; moneyCols?: number[]; wide?: number[] }
export interface ImportPlan { sheet: string; created: number; updated: number; skipped: number; errors: { row: number; msg: string }[]; notes: string[]; apply: () => void | Promise<void> }
export interface Ctx { db: Database; me: string }
export interface SheetDef {
  key: string;
  /** Excel sayfa adı = menüdeki başlık */
  title: string;
  perm: Permission;
  editPerm?: Permission;
  /** Yalnızca rapor (içe aktarılamaz) */
  readOnly?: boolean;
  hint?: string;
  build: (db: Database) => SheetData;
  plan?: (ctx: Ctx, rows: Row[], commit: Committer) => ImportPlan;
}
/** İçe aktarmayı uygulayan store aksiyonları (döngüsel import olmasın diye dışarıdan verilir) */
export interface Committer {
  importRecords: (key: ImportColl, items: never[], label: string) => { created: number; updated: number };
  importCertificates: (defs: Database['certificates']) => void;
  saveCompany: (c: Database['company']) => void;
  saveLists: (l: Database['lists']) => void;
}

// ---------------- Değer dönüştürücüler ----------------
const asDate = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`) : null);
const yes = (b?: boolean) => (b ? 'Evet' : 'Hayır');
const isYes = (v: string) => /^(evet|e|var|x|1|true|yes|✓)$/i.test(v.trim());
const splitList = (v: string) => v.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
const userName = (db: Database, id?: string) => db.users.find((u) => u.id === id)?.name ?? '';
const findUser = (db: Database, v: string) => { const k = foldKey(v); return k ? db.users.find((u) => foldKey(u.name) === k || foldKey(u.email) === k)?.id : undefined; };
function refName(db: Database, r?: EntityRef): string {
  if (!r) return '';
  if (r.type === 'customer') return db.customers.find((x) => x.id === r.id)?.companyName ?? '';
  if (r.type === 'lead') return db.leads.find((x) => x.id === r.id)?.companyName ?? '';
  if (r.type === 'contact') { const c = db.contacts.find((x) => x.id === r.id); return c ? `${c.firstName} ${c.lastName}`.trim() : ''; }
  if (r.type === 'job') return db.jobs.find((x) => x.id === r.id)?.code ?? '';
  return '';
}
function findRef(db: Database, v: string, current?: EntityRef): EntityRef | undefined | null {
  if (!v.trim()) return undefined;
  if (current && foldKey(refName(db, current)) === foldKey(v)) return current;
  const co = findCompany(db, v);
  if (co) return co;
  const k = foldKey(v);
  const ct = db.contacts.find((c) => foldKey(`${c.firstName} ${c.lastName}`) === k);
  if (ct) return { type: 'contact', id: ct.id };
  const jb = db.jobs.find((j) => foldKey(j.code) === k);
  return jb ? { type: 'job', id: jb.id } : null;
}


// ---------------- Kayıt sayfası üreticisi ----------------
type Rec = any; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Col {
  h: string;
  kind?: 'date' | 'money' | 'wide';
  get: (x: Rec, db: Database) => Cell;
  /** Hücreyi kayda yazar; hata metni dönerse satırda uyarı gösterilir */
  set?: (x: Rec, v: string, ctx: Ctx) => string | void;
}
const text = (h: string, k: string, opts: { required?: boolean; wide?: boolean } = {}): Col => ({
  h, kind: opts.wide ? 'wide' : undefined, get: (x) => x[k] ?? '',
  set: (x, v) => { if (opts.required && !v) return `${h} boş olamaz.`; x[k] = v || (opts.required ? x[k] : undefined); },
});
const date = (h: string, k: string, required = false): Col => ({
  h, kind: 'date', get: (x) => asDate(x[k]),
  set: (x, v) => { if (!v) { if (required) return `${h} boş olamaz.`; x[k] = undefined; return; } const d = parseFlexibleDate(v); if (!d) return `${h}: “${v}” tarih değil (gg.aa.yyyy).`; if (String(x[k] ?? '').slice(0, 10) !== d) x[k] = d; },
});
const money = (h: string, k: string, kind: 'money' | undefined = 'money'): Col => ({
  h, kind, get: (x) => x[k] ?? null,
  set: (x, v) => { if (!v) { x[k] = 0; return; } const n = parseFlexibleNumber(v); if (n === null) return `${h}: “${v}” sayı değil.`; x[k] = n; },
});
const list = (h: string, k: string): Col => ({ h, get: (x) => (x[k] ?? []).join(', '), set: (x, v) => { x[k] = splitList(v); } });
const bool = (h: string, k: string): Col => ({ h, get: (x) => yes(x[k]), set: (x, v) => { x[k] = v ? isYes(v) : undefined; } });
function choice(h: string, k: string, labels: Record<string, string>, required = true): Col {
  const by = new Map(Object.entries(labels).flatMap(([key, l]) => [[foldKey(l), key], [foldKey(key), key]] as [string, string][]));
  return {
    h, get: (x) => labels[x[k]] ?? x[k] ?? '',
    set: (x, v) => {
      if (!v) { if (required) return; x[k] = undefined; return; }
      const m = by.get(foldKey(v)); if (!m) return `${h}: “${v}” tanınmadı. Geçerli: ${Object.values(labels).join(', ')}`; x[k] = m;
    },
  };
}
const user = (h: string, k: string, required = true): Col => ({
  h, get: (x, db) => userName(db, x[k]),
  set: (x, v, { db }) => { if (!v) { if (!required) x[k] = undefined; return; } const id = findUser(db, v); if (!id) return `${h}: “${v}” kullanıcılar arasında yok.`; x[k] = id; },
});
const users = (h: string, k: string): Col => ({
  h, get: (x, db) => (x[k] ?? []).map((id: string) => userName(db, id)).filter(Boolean).join(', '),
  set: (x, v, { db }) => { const ids = splitList(v).map((n) => findUser(db, n)); x[k] = ids.filter(Boolean); if (ids.some((i) => !i)) return `${h}: bazı adlar kullanıcılar arasında yok.`; },
});
const related = (h: string, k = 'related'): Col => ({
  h, get: (x, db) => refName(db, x[k]),
  set: (x, v, { db }) => { const r = findRef(db, v, x[k]); if (r === null) return `${h}: “${v}” sistemde bulunamadı; bağlantı boş bırakıldı.`; x[k] = r; },
});
const idCol = (h = 'Kayıt No', k = 'id'): Col => ({ h, get: (x) => x[k] });

interface RecordSheetOpts {
  key: string; title: string; perm: Permission; editPerm: Permission; coll: ImportColl; hint?: string;
  cols: Col[];
  rows: (db: Database) => Rec[];
  /** Kimlik sütunu başlığı ve kayıt alanı (varsayılan: Kayıt No → id) */
  id?: { h: string; k: string };
  /** Yeni kayıt şablonu; verilmezse yeni kayıt açılmaz (yalnızca güncelleme) */
  blank?: (ctx: Ctx) => Rec;
  validate?: (x: Rec, ctx: Ctx) => string | null;
  /** Yazmadan önce son düzeltmeler (ör. firma adı alanını güncelle) */
  finalize?: (x: Rec, ctx: Ctx) => void;
}
function recordSheet(o: RecordSheetOpts): SheetDef {
  const id = o.id ?? { h: 'Kayıt No', k: 'id' };
  const cols = [idCol(id.h, id.k), ...o.cols];
  return {
    key: o.key, title: o.title, perm: o.perm, editPerm: o.editPerm, hint: o.hint,
    build: (db) => ({
      headers: cols.map((c) => c.h),
      rows: o.rows(db).map((x) => cols.map((c) => c.get(x, db))),
      dateCols: cols.map((c, i) => (c.kind === 'date' ? i : -1)).filter((i) => i >= 0),
      moneyCols: cols.map((c, i) => (c.kind === 'money' ? i : -1)).filter((i) => i >= 0),
      wide: cols.map((c, i) => (c.kind === 'wide' ? i : -1)).filter((i) => i >= 0),
    }),
    plan: (ctx, rows, commit) => {
      const existing = o.rows(ctx.db);
      const byId = new Map(existing.map((x) => [String(x[id.k] ?? '').trim(), x]));
      const errors: ImportPlan['errors'] = [];
      const out: Rec[] = [];
      let created = 0, updated = 0, skipped = 0;
      const headerOf = (r: Row, h: string) => Object.keys(r).find((k) => foldKey(k) === foldKey(h));
      rows.forEach((r, i) => {
        const rowNo = i + 2;
        const key = (r[headerOf(r, id.h) ?? ''] ?? '').trim();
        const prev = key ? byId.get(key) : undefined;
        if (key && !prev && !o.blank) { skipped++; errors.push({ row: rowNo, msg: `${id.h} “${key}” bulunamadı; satır atlandı.` }); return; }
        if (!prev && !o.blank) { skipped++; errors.push({ row: rowNo, msg: `${id.h} boş; bu sayfada yeni kayıt eklenemez.` }); return; }
        const x: Rec = prev ? structuredClone(prev) : { ...o.blank!(ctx) };
        if (!prev && key && id.k !== 'id') x[id.k] = key;
        for (const c of o.cols) {
          const h = headerOf(r, c.h);
          if (h === undefined || !c.set) continue;
          const msg = c.set(x, (r[h] ?? '').trim(), ctx);
          if (msg) errors.push({ row: rowNo, msg });
        }
        o.finalize?.(x, ctx);
        const bad = o.validate?.(x, ctx);
        if (bad) { skipped++; errors.push({ row: rowNo, msg: `${bad} Satır atlandı.` }); return; }
        if (prev && sameRecord(prev, x)) return;
        if (prev) { x.updatedAt = new Date().toISOString(); updated++; } else created++;
        out.push(x);
      });
      return { sheet: o.title, created, updated, skipped, errors, notes: [], apply: () => { commit.importRecords(o.coll, out as never[], o.title); } };
    },
  };
}

// ---------------- Sayfalar ----------------
const STAGE_LABELS = Object.fromEntries(LEAD_STAGES.map((s) => [s.key, s.label]));
const STATUS_LABELS = Object.fromEntries(Object.entries(CUSTOMER_STATUS).map(([k, v]) => [k, v.label]));
const KIND_LABELS = Object.fromEntries(Object.entries(EVENT_KINDS).map(([k, v]) => [k, v.label]));
const PRIORITY_LABELS = Object.fromEntries(Object.entries(PRIORITY).map(([k, v]) => [k, v.label]));
const DOC_STATUS_LABELS = Object.fromEntries(Object.entries(DOC_STATUS).map(([k, v]) => [k, v.label]));
const MOOD_LABELS = Object.fromEntries(MOODS.map((m) => [m.key, m.label]));
const PAY_STATUS: Record<string, string> = { pending: 'Bekliyor', paid: 'Ödendi', cancelled: 'İptal' };
const ts = () => new Date().toISOString();
const location: Col[] = [
  { h: 'Enlem', get: (x) => x.location?.lat ?? null, set: (x, v) => { if (!v) { x.location = undefined; return; } const n = parseFlexibleNumber(v); if (n === null) return `Enlem “${v}” sayı değil.`; x.location = { lat: n, lng: x.location?.lng ?? 0 }; } },
  { h: 'Boylam', get: (x) => x.location?.lng ?? null, set: (x, v) => { if (!v) { x.location = undefined; return; } const n = parseFlexibleNumber(v); if (n === null) return `Boylam “${v}” sayı değil.`; if (x.location) x.location = { ...x.location, lng: n }; } },
];
const companyCommon: Col[] = [
  text('Sektör', 'sector'), text('Yetkili', 'contactName'), text('Yetkili ünvanı', 'contactTitle'), text('E-posta', 'email'), text('Telefon', 'phone'),
  text('İl', 'city'), text('İlçe', 'district'), text('Adres', 'address', { wide: true }), text('Web sitesi', 'website'),
  { h: 'Sertifikalar', get: (x) => (x.certificates ?? []).join(', '), set: (x, v, { db }) => {
    const codes = splitList(v); const known = new Map(db.certificates.flatMap((c) => [[foldKey(c.code), c.code], [foldKey(c.short), c.code], [foldKey(c.name), c.code]] as [string, string][]));
    const res = codes.map((c) => known.get(foldKey(c))); x.certificates = res.filter(Boolean);
    const bad = codes.filter((_, i) => !res[i]); if (bad.length) return `Tanımsız sertifika: ${bad.join(', ')} (Sertifikalar sayfasından ekleyebilirsiniz).`;
  } },
  choice('Tutum', 'mood', MOOD_LABELS, false), list('Etiketler', 'tags'), bool('Toplu e-posta almasın', 'emailOptOut'), user('Sorumlu', 'ownerId'), text('Notlar', 'notes', { wide: true }),
];

export function buildSheets(): SheetDef[] {
  return [
    recordSheet({
      key: 'customers', title: 'Müşteriler', perm: 'customers.view', editPerm: 'customers.edit', coll: 'customers',
      hint: 'Hizmet abonelikleri müşteri ekranından düzenlenir; burada yalnızca okunur.',
      rows: (db) => db.customers,
      cols: [text('Firma', 'companyName', { required: true }), text('Vergi No', 'taxNumber'), text('Vergi Dairesi', 'taxOffice'), ...companyCommon,
        date('Başlangıç', 'startDate'), choice('Durum', 'status', STATUS_LABELS), list('Diğer adlar', 'aliases'),
        { h: 'Hizmetler', get: (x, db) => x.subscriptions.filter((s: Rec) => s.active).map((s: Rec) => `${db.packages.find((p) => p.id === s.packageId)?.name ?? '?'} (${CYCLE_LABELS[s.billingCycle as 'monthly'] ?? ''})`).join(', ') },
        ...location],
      blank: ({ me }) => ({ id: uid('c_'), companyName: '', taxNumber: '', taxOffice: '', sector: '', contactName: '', email: '', phone: '', city: '', startDate: today(), status: 'active', ownerId: me, tags: [], certificates: [], subscriptions: [], createdAt: ts(), updatedAt: ts() }),
      validate: (x) => (!x.companyName ? 'Firma adı boş.' : null),
      finalize: (x) => { x.taxNumber ??= ''; x.taxOffice ??= ''; x.sector ??= ''; x.contactName ??= ''; x.email ??= ''; x.phone ??= ''; x.city ??= ''; },
    }),
    recordSheet({
      key: 'leads', title: 'Potansiyel Müşteriler', perm: 'leads.view', editPerm: 'leads.edit', coll: 'leads',
      rows: (db) => db.leads,
      cols: [text('Müşteri ID', 'leadCode'), text('Firma', 'companyName', { required: true }), text('Vergi No', 'taxNumber'), text('Vergi Dairesi', 'taxOffice'), ...companyCommon,
        choice('Aşama', 'stage', STAGE_LABELS), money('Olasılık %', 'probability', undefined), choice('Kaynak', 'source', LEAD_SOURCES),
        text('Takip durumu', 'followStatus'), text('Planlama', 'planning'), text('Referans', 'reference'),
        date('Son temas', 'lastContactDate'), date('Son görüşme', 'lastMeetingDate'), date('Beklenen kapanış', 'expectedCloseDate'), text('Kayıp nedeni', 'lostReason'), ...location],
      blank: ({ me }) => ({ id: uid('l_'), companyName: '', sector: '', contactName: '', email: '', phone: '', city: '', source: 'other', stage: 'new', probability: 10, interests: [], ownerId: me, tags: [], certificates: [], createdAt: ts(), updatedAt: ts() }),
      validate: (x) => (!x.companyName ? 'Firma adı boş.' : null),
      finalize: (x) => { x.sector ??= ''; x.contactName ??= ''; x.email ??= ''; x.phone ??= ''; x.city ??= ''; },
    }),
    recordSheet({
      key: 'contacts', title: 'Kişiler', perm: 'contacts.view', editPerm: 'contacts.manage', coll: 'contacts',
      rows: (db) => db.contacts,
      cols: [text('Ad', 'firstName', { required: true }), text('Soyad', 'lastName'), choice('Tür', 'kind', CONTACT_KINDS),
        { h: 'Firma', get: (x) => x.employments.find((e: Rec) => e.current)?.companyName ?? '', set: (x, v, { db }) => {
          const cur = x.employments.find((e: Rec) => e.current);
          if (!v) { if (cur) cur.current = false; return; }
          if (cur && foldKey(cur.companyName) === foldKey(v)) return;
          const ref = findCompany(db, v);
          x.employments = [{ id: uid('em_'), entityType: ref?.type, entityId: ref?.id, companyName: v, title: cur?.title, startDate: today(), current: true }, ...x.employments.map((e: Rec) => (e.current ? { ...e, current: false, endDate: e.endDate ?? today() } : e))];
        } },
        { h: 'Ünvan', get: (x) => x.employments.find((e: Rec) => e.current)?.title ?? '', set: (x, v) => { const cur = x.employments.find((e: Rec) => e.current); if (cur) cur.title = v || undefined; } },
        text('E-posta', 'email'), text('Telefon', 'phone'), text('Telefon 2', 'phone2'), text('İl', 'city'), text('İlçe', 'district'), text('Adres', 'address', { wide: true }),
        date('Doğum günü', 'birthday'), choice('Tutum', 'mood', MOOD_LABELS, false), list('Etiketler', 'tags'), user('Sorumlu', 'ownerId'), text('Notlar', 'notes', { wide: true })],
      blank: ({ me }) => ({ id: uid('ct_'), firstName: '', lastName: '', kind: 'other', employments: [], tags: [], ownerId: me, createdAt: ts(), updatedAt: ts() }),
      validate: (x) => (!x.firstName ? 'Ad boş.' : null),
      finalize: (x) => { x.lastName ??= ''; },
    }),
    recordSheet({
      key: 'events', title: 'Takvim', perm: 'calendar.view', editPerm: 'calendar.manage', coll: 'events',
      rows: (db) => [...db.events].sort((a, b) => a.date.localeCompare(b.date)),
      cols: [text('Başlık', 'title', { required: true }), choice('Tür', 'kind', KIND_LABELS), date('Tarih', 'date', true), text('Saat', 'time'),
        money('Süre (dk)', 'duration', undefined), text('Yer', 'location'), related('İlgili kayıt'), users('Katılımcılar', 'userIds'),
        money('Hatırlatma (dk önce)', 'remindBefore', undefined), bool('Tamamlandı', 'done'), text('Açıklama', 'description', { wide: true })],
      blank: ({ me }) => ({ id: uid('ev_'), title: '', kind: 'meeting', date: today(), userIds: [me], createdBy: me, createdAt: ts() }),
      validate: (x) => (!x.title ? 'Başlık boş.' : x.time && !/^\d{1,2}:\d{2}$/.test(x.time) ? `Saat “${x.time}” SS:dd biçiminde olmalı.` : null),
      finalize: (x) => { if (!x.duration) x.duration = undefined; if (!x.remindBefore) x.remindBefore = undefined; },
    }),
    recordSheet({
      key: 'tasks', title: 'Yapılacaklar', perm: 'tasks.view', editPerm: 'tasks.manage', coll: 'tasks',
      rows: (db) => db.tasks,
      cols: [text('Görev', 'title', { required: true }), date('Bitiş', 'dueDate', true), choice('Öncelik', 'priority', PRIORITY_LABELS), user('Atanan', 'assigneeId'),
        { h: 'İlgili firma', get: (x, db) => refName(db, x.relatedType ? { type: x.relatedType, id: x.relatedId } : undefined), set: (x, v, { db }) => {
          if (!v) { x.relatedType = undefined; x.relatedId = undefined; return; }
          const r = findCompany(db, v); if (!r) return `İlgili firma “${v}” bulunamadı.`; x.relatedType = r.type; x.relatedId = r.id;
        } },
        bool('Tamamlandı', 'done'),
        { h: 'Alt maddeler', kind: 'wide', get: (x) => (x.checklist ?? []).map((c: Rec) => `${c.done ? '[x]' : '[ ]'} ${c.text}`).join('\n'), set: (x, v) => {
          x.checklist = v.split('\n').map((s) => s.trim()).filter(Boolean).map((s) => { const done = /^\[x\]/i.test(s); const t = s.replace(/^\[[ x]?\]\s*/i, ''); const prev = (x.checklist ?? []).find((c: Rec) => c.text === t); return { id: prev?.id ?? uid('ci_'), text: t, done }; });
        } },
        text('Açıklama', 'description', { wide: true })],
      blank: ({ me }) => ({ id: uid('t_'), title: '', dueDate: today(), priority: 'medium', done: false, assigneeId: me, createdBy: me, createdAt: ts() }),
      validate: (x) => (!x.title ? 'Görev boş.' : null),
    }),
    {
      key: 'jobs', title: 'İş Takibi', perm: 'jobs.view', editPerm: 'jobs.manage',
      hint: 'DİİB ve diğer işler aynı sayfada; "Hizmetin adı" iş türüdür. İş Takibi ekranından türe özel (DİİB / Diğer işler) liste de indirilebilir.',
      build: (db) => buildJobSheet(db, db.jobs),
      plan: (ctx, rows, commit) => jobPlan(ctx, rows, commit, 'Diğer'),
    },
    recordSheet({
      key: 'documents', title: 'Teklif & Sözleşme', perm: 'documents.view', editPerm: 'documents.manage', coll: 'documents', id: { h: 'Belge No', k: 'number' },
      hint: 'Kalemler “açıklama | adet | birim fiyat | indirim %” biçiminde, her satıra bir kalem.',
      rows: (db) => db.documents,
      cols: [choice('Tür', 'kind', { proposal: 'Teklif', contract: 'Sözleşme' }), text('Başlık', 'title', { required: true }),
        { h: 'Firma', get: (x) => x.partyName, set: (x, v, { db }) => { if (!v) return 'Firma boş olamaz.'; x.partyName = v; const r = findCompany(db, v); x.related = r ?? (foldKey(refName(db, x.related)) === foldKey(v) ? x.related : undefined); } },
        choice('Durum', 'status', DOC_STATUS_LABELS), date('Tarih', 'issueDate', true), date('Geçerlilik', 'validUntil'),
        choice('Para birimi', 'currency', { TRY: 'TRY', USD: 'USD', EUR: 'EUR' }), money('KDV %', 'vatRate', undefined),
        { h: 'Kalemler', kind: 'wide', get: (x) => x.lines.map((l: Rec) => [l.description, l.quantity, l.unitPrice, l.discount].join(' | ')).join('\n'), set: (x, v) => {
          const lines = v.split('\n').map((s) => s.trim()).filter(Boolean).map((s) => s.split('|').map((p) => p.trim()));
          const bad = lines.find((p) => p.length < 3 || parseFlexibleNumber(p[1]) === null || parseFlexibleNumber(p[2]) === null);
          if (bad) return `Kalem “${bad.join(' | ')}” okunamadı (açıklama | adet | birim fiyat | indirim %).`;
          x.lines = lines.map((p, i) => ({ id: x.lines[i]?.id ?? uid('dl_'), packageId: x.lines[i]?.description === p[0] ? x.lines[i].packageId : undefined, description: p[0], quantity: parseFlexibleNumber(p[1]) ?? 1, unitPrice: parseFlexibleNumber(p[2]) ?? 0, discount: parseFlexibleNumber(p[3] ?? '') ?? 0 }));
        } },
        { h: 'Toplam (KDV hariç)', kind: 'money', get: (x) => Math.round(x.lines.reduce((s: number, l: Rec) => s + l.quantity * l.unitPrice * (1 - (l.discount || 0) / 100), 0) * 100) / 100 },
        user('Sorumlu', 'ownerId'), text('Metin', 'body', { wide: true })],
      blank: ({ me, db }) => ({ id: uid('doc_'), kind: 'proposal', number: '', title: '', partyName: '', body: '', lines: [], vatRate: db.company.vatRate ?? 20, currency: 'TRY', issueDate: today(), status: 'draft', ownerId: me, createdAt: ts(), updatedAt: ts() }),
      validate: (x) => (!x.title ? 'Başlık boş.' : !x.partyName ? 'Firma boş.' : null),
    }),
    recordSheet({
      key: 'templates', title: 'Toplu E-posta', perm: 'messages.send', editPerm: 'messages.send', coll: 'templates',
      hint: 'E-posta şablonları. Gönderim geçmişi dışa aktarılmaz.',
      rows: (db) => db.templates,
      cols: [text('Şablon adı', 'name', { required: true }), text('Konu', 'subject', { required: true }), text('İçerik', 'body', { required: true, wide: true })],
      blank: () => ({ id: uid('tpl_'), name: '', subject: '', body: '', createdAt: ts(), updatedAt: ts() }),
      validate: (x) => (!x.name || !x.subject ? 'Ad ve konu zorunlu.' : null),
    }),
    {
      key: 'route', title: 'Harita & Rota', perm: 'routes.view', editPerm: 'customers.edit',
      hint: 'Firma konumları. Enlem/Boylam düzenlenip geri yüklenirse haritadaki konum güncellenir.',
      build: (db) => ({
        headers: ['Kayıt No', 'Tür', 'Firma', 'İl', 'İlçe', 'Adres', 'Enlem', 'Boylam'],
        rows: [...db.customers.map((c) => ['customer', c] as const), ...db.leads.filter((l) => !l.convertedCustomerId).map((l) => ['lead', l] as const)]
          .map(([t, x]) => [x.id, t === 'customer' ? 'Müşteri' : 'Potansiyel', x.companyName, x.city, x.district ?? '', x.address ?? '', x.location?.lat ?? null, x.location?.lng ?? null]),
        wide: [5],
      }),
      plan: (ctx, rows, commit) => {
        const errors: ImportPlan['errors'] = [];
        const patches: { id: string; lead: boolean; patch: Rec }[] = [];
        let skipped = 0;
        rows.forEach((r, i) => {
          const get = (h: string) => (r[Object.keys(r).find((k) => foldKey(k) === foldKey(h)) ?? ''] ?? '').trim();
          const id = get('Kayıt No');
          const cu = ctx.db.customers.find((x) => x.id === id);
          const c = cu ?? ctx.db.leads.find((x) => x.id === id);
          if (!c) { skipped++; errors.push({ row: i + 2, msg: `Kayıt No “${id}” bulunamadı.` }); return; }
          const lat = parseFlexibleNumber(get('Enlem')), lng = parseFlexibleNumber(get('Boylam'));
          const patch = { city: get('İl') || c.city, district: get('İlçe') || undefined, address: get('Adres') || undefined, location: lat !== null && lng !== null ? { lat, lng } : undefined };
          const before = { city: c.city, district: c.district, address: c.address, location: c.location };
          if (JSON.stringify(patch) === JSON.stringify(before)) return;
          patches.push({ id, lead: !cu, patch });
        });
        return {
          sheet: 'Harita & Rota', created: 0, updated: patches.length, skipped, errors, notes: [],
          // Uygulama anında güncel kayda yalnızca konum alanları yazılır (aynı dosyadaki Müşteriler sayfası değişiklikleri korunur)
          apply: () => {
            const db = getDb();
            const pick = (lead: boolean) => patches.filter((p) => p.lead === lead).map((p) => { const cur = (lead ? db.leads : db.customers).find((x) => x.id === p.id); return cur ? { ...cur, ...p.patch, updatedAt: ts() } : null; }).filter(Boolean);
            commit.importRecords('customers', pick(false) as never[], 'Harita & Rota');
            commit.importRecords('leads', pick(true) as never[], 'Harita & Rota');
          },
        };
      },
    },
    recordSheet({
      key: 'cards', title: 'Kartvizitler', perm: 'cards.manage', editPerm: 'cards.manage', coll: 'cards',
      rows: (db) => db.cards,
      cols: [text('Ad soyad', 'fullName', { required: true }), text('Firma', 'company'), text('Ünvan', 'title'), text('Telefon', 'phone'), text('E-posta', 'email'),
        text('Web sitesi', 'website'), text('Adres', 'address', { wide: true }), text('Notlar', 'notes', { wide: true })],
      blank: ({ me }) => ({ id: uid('bc_'), fileIds: [], fullName: '', createdBy: me, createdAt: ts() }),
      validate: (x) => (!x.fullName ? 'Ad soyad boş.' : null),
    }),
    {
      key: 'balance', title: 'Cari Bakiye', perm: 'balance.view', readOnly: true,
      hint: 'Faturalar ve tahsilatlardan hesaplanır; değiştirmek için Faturalar / Tahsilatlar sayfalarını düzenleyin.',
      build: (db) => ({
        headers: ['Alıcı Adı', 'Devir', 'Fatura Toplamı', 'Ödeme Toplamı', 'Bakiye', 'Son fatura', 'Son ödeme'],
        rows: buildAccounts(db.customers, db.invoices, db.receipts).map((a) => [a.name, a.opening, a.invoiced, a.paid, a.balance, asDate(a.lastInvoice), asDate(a.lastPayment)]),
        moneyCols: [1, 2, 3, 4], dateCols: [5, 6],
      }),
    },
    recordSheet({
      key: 'invoices', title: 'Faturalar', perm: 'invoices.view', editPerm: 'invoices.edit', coll: 'invoices',
      rows: (db) => db.invoices,
      cols: [{ h: 'Fatura No', get: (x) => x.invoiceNo, set: (x, v) => { x.invoiceNo = v; } }, choice('Tür', 'kind', { invoice: 'Fatura', opening: 'Devir' }),
        { h: 'Alıcı Adı', get: (x) => x.buyerName, set: (x, v, { db }) => { if (!v) return 'Alıcı adı boş olamaz.'; if (foldKey(v) !== foldKey(x.buyerName)) { x.buyerName = v; const r = findCompany(db, v); x.customerId = r?.type === 'customer' ? r.id : undefined; } } },
        { h: 'Eşleşen müşteri', get: (x, db) => db.customers.find((c) => c.id === x.customerId)?.companyName ?? '' },
        date('Fatura Tarihi', 'invoiceDate', true), money('Tutar', 'amount'), text('Senaryo', 'scenario'), text('Not', 'note', { wide: true })],
      blank: () => ({ id: uid('inv_'), kind: 'invoice', buyerName: '', invoiceNo: '', invoiceDate: today(), amount: 0, createdAt: ts() }),
      validate: (x) => (!x.buyerName ? 'Alıcı adı boş.' : x.kind === 'invoice' && !x.invoiceNo ? 'Fatura no boş.' : null),
    }),
    recordSheet({
      key: 'receipts', title: 'Tahsilatlar', perm: 'receipts.view', editPerm: 'receipts.edit', coll: 'receipts',
      rows: (db) => db.receipts,
      cols: [{ h: 'Firma', get: (x) => x.payerName, set: (x, v, { db }) => { if (!v) return 'Firma boş olamaz.'; if (foldKey(v) !== foldKey(x.payerName)) { x.payerName = v; const r = findCompany(db, v); x.customerId = r?.type === 'customer' ? r.id : undefined; } } },
        { h: 'Eşleşen müşteri', get: (x, db) => db.customers.find((c) => c.id === x.customerId)?.companyName ?? '' },
        date('Tarih', 'date', true), money('Tutar', 'amount'), text('Hesap', 'account'), text('Not', 'note', { wide: true })],
      blank: () => ({ id: uid('rc_'), payerName: '', amount: 0, date: today(), createdAt: ts() }),
      validate: (x) => (!x.payerName ? 'Firma boş.' : !(x.amount > 0) ? 'Tutar sıfırdan büyük olmalı.' : null),
    }),
    recordSheet({
      key: 'payments', title: 'Ödeme Planı', perm: 'payments.view', editPerm: 'payments.edit', coll: 'payments',
      hint: 'Ödeme planı müşterinin hizmetlerinden üretilir; burada durum, ödeme tarihi, yöntem ve fatura no güncellenebilir (yeni satır eklenmez).',
      rows: (db) => [...db.payments].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      cols: [{ h: 'Müşteri', get: (x, db) => db.customers.find((c) => c.id === x.customerId)?.companyName ?? '' },
        { h: 'Hizmet', get: (x, db) => db.packages.find((p) => p.id === x.packageId)?.name ?? '' },
        { h: 'Dönem', get: (x) => x.periodLabel }, date('Vade', 'dueDate', true), money('Tutar', 'amount'), choice('Durum', 'status', PAY_STATUS),
        date('Ödeme tarihi', 'paidAt'), choice('Yöntem', 'method', PAYMENT_METHODS, false), text('Fatura No', 'invoiceNo')],
    }),
    recordSheet({
      key: 'packages', title: 'Hizmet Paketleri', perm: 'packages.view', editPerm: 'packages.manage', coll: 'packages', id: { h: 'Kod', k: 'code' },
      rows: (db) => db.packages,
      cols: [text('Hizmet adı', 'name', { required: true }), text('Açıklama', 'description', { wide: true }), money('Aylık fiyat', 'monthlyPrice'), money('Yıllık fiyat', 'yearlyPrice'),
        { h: 'Özellikler', kind: 'wide', get: (x) => x.features.join('\n'), set: (x, v) => { x.features = v.split('\n').map((s) => s.trim()).filter(Boolean); } },
        bool('Aktif', 'active'), text('Renk', 'color')],
      blank: () => ({ id: uid('p_'), code: '', name: '', description: '', monthlyPrice: 0, yearlyPrice: 0, features: [], color: '#4f46e5', active: true, createdAt: ts() }),
      validate: (x) => (!x.code ? 'Kod boş.' : !x.name ? 'Hizmet adı boş.' : null),
      finalize: (x) => { x.description ??= ''; x.color ??= '#4f46e5'; x.active ??= true; },
    }),
    {
      key: 'certificates', title: 'Sertifikalar', perm: 'certificates.view', editPerm: 'certificates.manage',
      build: (db) => ({
        headers: ['Kod', 'Kısa ad', 'Tam adı', 'Grup', 'Renk', 'Açıklama', 'Müşteri sayısı', 'Potansiyel sayısı'],
        rows: db.certificates.map((c) => [c.code, c.short, c.name, c.group, c.color, c.description, db.customers.filter((x) => x.certificates?.includes(c.code)).length, db.leads.filter((x) => x.certificates?.includes(c.code)).length]),
        wide: [5],
      }),
      plan: (ctx, rows, commit) => {
        const errors: ImportPlan['errors'] = [];
        const defs: Database['certificates'] = [];
        let created = 0, updated = 0;
        rows.forEach((r, i) => {
          const get = (h: string) => (r[Object.keys(r).find((k) => foldKey(k) === foldKey(h)) ?? ''] ?? '').trim();
          const code = get('Kod');
          if (!code) { errors.push({ row: i + 2, msg: 'Kod boş; satır atlandı.' }); return; }
          const prev = ctx.db.certificates.find((c) => c.code === code);
          const def = { code, short: get('Kısa ad') || prev?.short || code, name: get('Tam adı') || prev?.name || code, group: get('Grup') || prev?.group || CERT_GROUPS[3], color: /^#[0-9a-f]{6}$/i.test(get('Renk')) ? get('Renk') : prev?.color ?? '#64748b', description: get('Açıklama') };
          if (prev && JSON.stringify(prev) === JSON.stringify(def)) return;
          if (prev) updated++; else created++;
          defs.push(def);
        });
        return { sheet: 'Sertifikalar', created, updated, skipped: 0, errors, notes: [], apply: () => { if (defs.length) commit.importCertificates(defs); } };
      },
    },
    {
      key: 'certHolders', title: 'Sertifikalı Firmalar', perm: 'certificates.view', editPerm: 'certificates.manage',
      hint: 'Sertifikaya sahip firmalar. SERTİFİKA sütununda sertifikanın kodu veya kısa adı yazmalıdır.',
      build: (db) => {
        const reg = registryNow();
        return holdersSheet(db.certificates.filter((c) => reg[c.code]?.length).map((c) => ({ code: c.code, cert: c.short, list: reg[c.code] })), { withCert: true, withId: true });
      },
      plan: (ctx, rows) => {
        const reg = registryNow();
        const known = new Map(ctx.db.certificates.flatMap((c) => [[foldKey(c.short), c.code], [foldKey(c.code), c.code]] as [string, string][]));
        const groups = new Map<string, { rows: Row[]; nos: number[] }>();
        const out: ImportPlan = { sheet: 'Sertifikalı Firmalar', created: 0, updated: 0, skipped: 0, errors: [], notes: [], apply: () => undefined };
        rows.forEach((r, i) => {
          const v = r[Object.keys(r).find((k) => foldKey(k) === 'sertifika') ?? ''] ?? '';
          const code = known.get(foldKey(v));
          if (!code) { out.skipped++; out.errors.push({ row: i + 2, msg: v ? `“${v}” sertifikası tanımlı değil; satır atlandı.` : 'Sertifika boş; satır atlandı.' }); return; }
          const g = groups.get(code) ?? { rows: [], nos: [] };
          g.rows.push(r); g.nos.push(i + 2); groups.set(code, g);
        });
        const plans = [...groups].map(([code, g]) => ({ code, p: planHolders(reg[code] ?? [], g.rows, (i) => g.nos[i]) }));
        plans.forEach(({ p }) => { out.created += p.created; out.updated += p.updated; out.skipped += p.skipped; out.errors.push(...p.errors); out.notes.push(...p.notes); });
        out.apply = async () => { for (const { code, p } of plans) if (p.created + p.updated) await saveHolders(code, p.list); };
        return out;
      },
    },
    recordSheet({
      key: 'notes', title: 'Çalışma Notları', perm: 'notes.view', editPerm: 'notes.manage', coll: 'notes',
      rows: (db) => db.notes,
      cols: [text('Başlık', 'title', { required: true }), text('Kategori', 'category'), list('Etiketler', 'tags'), bool('Sabitlendi', 'pinned'), related('İlgili kayıt'),
        { h: 'Yazan', get: (x, db) => userName(db, x.createdBy) }, text('Not', 'body', { wide: true })],
      blank: ({ me }) => ({ id: uid('n_'), title: '', category: 'Genel', body: '', tags: [], createdBy: me, createdAt: ts(), updatedAt: ts() }),
      validate: (x) => (!x.title ? 'Başlık boş.' : null),
      finalize: (x) => { x.category ||= 'Genel'; x.body ??= ''; },
    }),
    recordSheet({
      key: 'users', title: 'Kullanıcılar', perm: 'users.manage', editPerm: 'users.manage', coll: 'users',
      hint: 'Şifreler dışa aktarılmaz. Yetkili sekmeler “Müşteriler (düzenle, sil); Kişiler” biçiminde yazılır. Yeni kullanıcı Kullanıcılar sayfasından eklenir.',
      rows: (db) => db.users,
      cols: [text('Ad soyad', 'name', { required: true }), { h: 'E-posta', get: (x) => x.email }, text('Telefon', 'phone'), text('Ünvan', 'title'),
        { h: 'Tam yetki', get: (x) => yes(x.role === 'admin'), set: (x, v) => {
          if (x.id === 'u_admin' || !v) return;
          if (isYes(v) && x.role !== 'admin') { x.role = 'admin'; delete x.permissions; }
          else if (!isYes(v) && x.role === 'admin') { x.role = 'sales'; x.permissions = x.permissions ?? []; }
        } },
        { h: 'Yetkili sekmeler', get: (x) => (x.role === 'admin' ? 'Tümü' : permissionsToText(x.permissions)), set: (x, v) => {
          if (x.role === 'admin' || foldKey(v) === foldKey('Tümü')) return;
          if (v.trim() === permissionsToText(x.permissions)) return; // değişmediyse yetkilere dokunma
          const r = textToPermissions(v); x.permissions = r.perms;
          if (r.unknown.length) return `Tanınmayan sekme: ${r.unknown.join(', ')}`;
        } },
        { h: 'Aktif', get: (x) => yes(x.active), set: (x, v) => { if (x.id !== 'u_admin' && v) x.active = isYes(v); } }],
    }),
    {
      key: 'settings', title: 'Ayarlar', perm: 'settings.manage', editPerm: 'settings.manage',
      hint: 'Şirket bilgileri ve listeler (iş türleri, not kategorileri). "Değer" sütunu düzenlenebilir.',
      build: (db) => ({
        headers: ['Ayar', 'Değer'],
        rows: [
          ...COMPANY_KEYS.map(([k, l]) => [l, String(db.company[k] ?? '')]),
          ['İş türleri', db.lists.jobTypes.join('\n')],
          ['Not kategorileri', db.lists.noteCategories.join('\n')],
          ...db.lists.jobTypes.map((t) => [`Şablon: ${t}`, (db.lists.jobTemplates[t]?.fields ?? []).join('\n')]),
        ],
        wide: [1],
      }),
      plan: (ctx, rows, commit) => {
        const map = new Map(rows.map((r) => { const v = Object.values(r); return [foldKey(v[0] ?? ''), v[1] ?? ''] as const; }));
        const company = { ...ctx.db.company };
        for (const [k, l] of COMPANY_KEYS) {
          const v = map.get(foldKey(l)); if (v === undefined) continue;
          if (k === 'vatRate') { const n = parseFlexibleNumber(v); if (n !== null) company.vatRate = n; }
          else if (k === 'currency') { if (['TRY', 'USD', 'EUR'].includes(v.trim())) company.currency = v.trim() as 'TRY'; }
          else company[k] = v.trim();
        }
        const lines = (v?: string) => (v ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
        const lists = { ...ctx.db.lists, jobTemplates: { ...ctx.db.lists.jobTemplates } };
        const jt = map.get(foldKey('İş türleri')); if (jt !== undefined && lines(jt).length) lists.jobTypes = [...new Set(lines(jt))];
        const nc = map.get(foldKey('Not kategorileri')); if (nc !== undefined && lines(nc).length) lists.noteCategories = [...new Set(lines(nc))];
        for (const t of lists.jobTypes) { const v = map.get(foldKey(`Şablon: ${t}`)); if (v !== undefined && lines(v).length) lists.jobTemplates[t] = { ...(lists.jobTemplates[t] ?? { steps: [] }), fields: lines(v) }; }
        const changedCompany = JSON.stringify(company) !== JSON.stringify(ctx.db.company);
        const changedLists = JSON.stringify(lists) !== JSON.stringify(ctx.db.lists);
        return { sheet: 'Ayarlar', created: 0, updated: Number(changedCompany) + Number(changedLists), skipped: 0, errors: [], notes: [], apply: () => { if (changedCompany) commit.saveCompany(company); if (changedLists) commit.saveLists(lists); } };
      },
    },
  ];
}
const COMPANY_KEYS: [keyof Database['company'], string][] = [['name', 'Şirket adı'], ['email', 'E-posta'], ['phone', 'Telefon'], ['address', 'Adres'], ['taxNumber', 'Vergi No'], ['currency', 'Para birimi'], ['vatRate', 'KDV %']];

/** İş Takibi sayfası (DİİB / Diğer işler biçimleri dahil) */
export function jobPlan(ctx: Ctx, rows: Row[], commit: Committer, defaultType: string): ImportPlan {
  // DİİB listesi: "Hizmetin adı" yok ama "Belge No" var → DİİB
  const headers = new Set(rows.flatMap((r) => Object.keys(r)).map(foldKey));
  const type = !headers.has(foldKey('Hizmetin adı')) && headers.has(foldKey('Belge No')) ? 'DİİB' : defaultType;
  const p = planJobImport(ctx.db, rows, type, ctx.me, parseFlexibleDate);
  const notes: string[] = [];
  if (p.newTypes.length) notes.push(`Yeni iş türleri eklenecek: ${p.newTypes.join(', ')}`);
  if (p.unmatchedFirms.length) notes.push(`${p.unmatchedFirms.length} firma müşteri/potansiyel listesinde yok; firma adı işte metin olarak tutulacak: ${p.unmatchedFirms.slice(0, 8).join(', ')}${p.unmatchedFirms.length > 8 ? '…' : ''}`);
  return {
    sheet: 'İş Takibi', created: p.created, updated: p.updated, skipped: p.errors.filter((e) => e.msg.includes('atlandı')).length, errors: p.errors, notes,
    apply: () => {
      if (p.newTypes.length) commit.saveLists({ ...ctx.db.lists, jobTypes: [...new Set([...ctx.db.lists.jobTypes.slice(0, -1), ...p.newTypes, ...ctx.db.lists.jobTypes.slice(-1)])] });
      commit.importRecords('jobs', p.jobs as never[], 'İş Takibi');
    },
  };
}

// ---------------- Excel dosyası okuma / yazma ----------------
async function loadExcel() {
  const mod = await import('exceljs');
  return (mod.default ?? mod) as typeof import('exceljs');
}
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const pad = (n: number) => String(n).padStart(2, '0');
function cellText(v: CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return `${pad(v.getUTCDate())}.${pad(v.getUTCMonth() + 1)}.${v.getUTCFullYear()}`;
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6);
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır';
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('').trim();
    if ('formula' in v || 'sharedFormula' in v) return cellText((v as { result?: CellValue }).result ?? null);
    if ('hyperlink' in v) return String((v as { text?: unknown }).text ?? '').trim();
    if ('text' in v) return String((v as { text: unknown }).text ?? '').trim();
  }
  return '';
}
const sheetName = (t: string) => t.replace(/[\\/?*[\]:]/g, '-').slice(0, 31);

/** Sayfaları tek bir Excel dosyası olarak indirir */
export async function downloadWorkbook(filename: string, sheets: { title: string; data: SheetData }[]) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GümrükCRM'; wb.created = new Date();
  for (const { title, data } of sheets) {
    const ws = wb.addWorksheet(sheetName(title), { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.addRow(data.headers);
    data.rows.forEach((r) => ws.addRow(r.map((c) => (c === undefined ? null : c))));
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    head.alignment = { vertical: 'middle', wrapText: true };
    head.height = 30;
    if (data.headers.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: data.headers.length } };
    data.headers.forEach((h, i) => {
      const col = ws.getColumn(i + 1);
      const longest = Math.max(h.length, ...data.rows.slice(0, 200).map((r) => { const c = r[i]; return c instanceof Date ? 10 : String(c ?? '').split('\n').reduce((m, s) => Math.max(m, s.length), 0); }));
      const wide = data.wide?.includes(i);
      col.width = Math.min(wide ? 60 : 40, Math.max(10, longest + 2));
      if (wide) col.alignment = { wrapText: true, vertical: 'top' };
      if (data.dateCols?.includes(i)) col.numFmt = 'dd.mm.yyyy';
      if (data.moneyCols?.includes(i)) col.numFmt = '#,##0.00';
    });
    head.alignment = { vertical: 'middle', wrapText: true };
  }
  const blob = new Blob([await wb.xlsx.writeBuffer()], { type: XLSX_TYPE });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Excel dosyasındaki tüm sayfaları satır nesnelerine çevirir (başlık satırı: ilk dolu satır) */
export async function readWorkbook(file: File): Promise<{ name: string; rows: Row[] }[]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xls')) throw new Error('Eski .xls biçimi desteklenmiyor. Excel’de “Farklı Kaydet → .xlsx” ile kaydedip tekrar deneyin.');
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.xlsm')) throw new Error('Lütfen .xlsx uzantılı bir Excel dosyası seçin.');
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const out: { name: string; rows: Row[] }[] = [];
  wb.eachSheet((ws) => {
    let headers: string[] | null = null;
    const rows: Row[] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals: string[] = [];
      row.eachCell({ includeEmpty: true }, (c, col) => { vals[col - 1] = cellText(c.value); });
      // Üstteki tek hücreli / birleştirilmiş başlık yazıları atlanır; ilk gerçek sütun satırı başlıktır
      if (!headers) { if (new Set(vals.filter(Boolean)).size >= 2) headers = Array.from(vals, (v) => (v ?? '').trim()); return; }
      if (!vals.some((v) => v && v.trim())) return;
      const r: Row = {};
      headers.forEach((h, i) => { if (h) r[h] = vals[i] ?? ''; });
      rows.push(r);
    });
    out.push({ name: ws.name, rows });
  });
  return out;
}

/** Dosyadaki sayfayı ilgili tanımla eşleştirir (sayfa adı = menü başlığı; tek sayfalı dosyada ilk sayfa) */
export function pickSheet(book: { name: string; rows: Row[] }[], def: SheetDef) {
  return book.find((s) => foldKey(s.name) === foldKey(sheetName(def.title))) ?? (book.length === 1 ? book[0] : undefined);
}
