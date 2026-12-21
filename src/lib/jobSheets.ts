// ---------------------------------------------------------------------------
// İş takibi ↔ Excel: "DİİB TAKİP LİSTESİ – REV" ve "Diğer işleri" biçimleri.
// İşin ek alanları türün şablonundaki sütun adlarıyla tutulur; "Belge/Başlama Tarihi",
// "Süre Sonu/Bitirilmesi gereken tarih" ve "NOTLARIM" işin ana alanlarına bağlıdır.
// ---------------------------------------------------------------------------
import type { Database, EntityRef, Job, JobTemplate } from '@/data/types';
import { JOB_STATUS, PRIORITY, defaultJobTemplate, fieldBinding, isDiibType, matchJobType } from './constants';
import { uid } from './utils';

export const foldKey = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export const templateOf = (lists: Database['lists'], type: string): JobTemplate => lists.jobTemplates?.[type] ?? defaultJobTemplate(type);

/** Firma adı: sistemdeki kayıt ya da (eşleşmediyse) Excel'deki ad */
export const FIRM_FIELD = 'FİRMA';

/** İşin bir şablon sütunundaki değeri (ana alana bağlıysa oradan) */
export function getJobField(j: Job, label: string): string {
  const b = fieldBinding(label);
  if (b === 'startDate') return j.startDate ?? '';
  if (b === 'dueDate') return j.dueDate ?? '';
  if (b === 'description') return j.description ?? '';
  if (label in j.fields) return j.fields[label] ?? '';
  const k = foldKey(label);
  const hit = Object.keys(j.fields).find((x) => foldKey(x) === k);
  return hit ? j.fields[hit] ?? '' : '';
}

/** Şablondaki ve işte bulunan tüm ek alan adları (ana alana bağlılar hariç), sırayla */
export function extraFieldKeys(j: Job, tpl: JobTemplate): string[] {
  const out = tpl.fields.filter((f) => !fieldBinding(f));
  const seen = new Set(out.map(foldKey));
  for (const k of Object.keys(j.fields)) if (k !== FIRM_FIELD && !seen.has(foldKey(k))) { out.push(k); seen.add(foldKey(k)); }
  return out;
}

export function firmName(db: Pick<Database, 'customers' | 'leads'>, j: Job): string {
  const r = j.related;
  if (r?.type === 'customer') return db.customers.find((c) => c.id === r.id)?.companyName ?? j.fields[FIRM_FIELD] ?? '';
  if (r?.type === 'lead') return db.leads.find((l) => l.id === r.id)?.companyName ?? j.fields[FIRM_FIELD] ?? '';
  return j.fields[FIRM_FIELD] ?? '';
}

/** Firma adını müşteri / potansiyel müşterilerle eşleştirir (yazım farklarına toleranslı) */
export function findCompany(db: Pick<Database, 'customers' | 'leads'>, name: string): (EntityRef & { type: 'customer' | 'lead' }) | undefined {
  const k = companyFold(name);
  if (!k) return undefined;
  const c = db.customers.find((x) => companyFold(x.companyName) === k || (x.aliases ?? []).some((a) => companyFold(a) === k));
  if (c) return { type: 'customer', id: c.id };
  const l = db.leads.find((x) => companyFold(x.companyName) === k);
  return l ? { type: 'lead', id: l.id } : undefined;
}
const companyFold = (s: string) => foldKey(s).replace(/\b(a s|as|ltd|sti|san|tic|ve|limited|sirketi|anonim)\b/g, ' ').replace(/\s+/g, ' ').trim();

/** Boş değerleri (undefined, '', [], false, 0 olmayan) eşit sayan karşılaştırma; updatedAt yok sayılır */
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.length ? v.map(canon) : undefined;
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) { if (k === 'updatedAt') continue; const c = canon(x); if (c !== undefined) o[k] = c; }
    return Object.keys(o).length ? o : undefined;
  }
  return v === '' || v === null || v === false ? undefined : v;
}
export const sameRecord = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

// ---------------- Dışa aktarma ----------------
export type Cell = string | number | Date | null;
export interface JobSheetData { headers: string[]; rows: Cell[][]; dateCols: number[]; wide: number[] }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const asCell = (v: string): Cell => (DATE_RE.test(v) ? new Date(`${v}T00:00:00Z`) : v);
export const JOB_EXTRA_HEADERS = ['İş No', 'İş başlığı', 'İş durumu', 'Öncelik', 'Sorumlu', 'Ekip', 'Adımlar'] as const;

/**
 * Seçilen işleri Excel tablosuna çevirir. Tek tür (ör. DİİB) seçildiyse sütunlar o türün listesidir;
 * birden çok tür varsa "Hizmetin adı" sütunu eklenir ve sütunlar birleştirilir (Diğer işleri biçimi).
 */
export function buildJobSheet(db: Database, jobs: Job[], types?: string[]): JobSheetData {
  const typeList = types ?? [...new Set(jobs.map((j) => j.type))];
  const multi = typeList.length !== 1;
  const fields: string[] = [];
  const seen = new Set<string>();
  const add = (f: string) => { const k = foldKey(f); if (k && !seen.has(k) && k !== foldKey(FIRM_FIELD)) { seen.add(k); fields.push(f); } };
  typeList.forEach((t) => templateOf(db.lists, t).fields.forEach(add));
  jobs.forEach((j) => Object.keys(j.fields).forEach(add));
  const headers = [FIRM_FIELD, ...(multi ? ['Hizmetin adı'] : []), ...fields, ...JOB_EXTRA_HEADERS];
  const uname = (id?: string) => db.users.find((u) => u.id === id)?.name ?? '';
  const rows = jobs.map((j) => {
    const own = new Set(templateOf(db.lists, j.type).fields.map(foldKey));
    return [
      firmName(db, j),
      ...(multi ? [j.type] : []),
      // Ana alana bağlı sütun, yalnızca işin kendi türünde varsa doldurulur (DİİB'de "Başlama Tarihi" boş kalır)
      ...fields.map((f) => (fieldBinding(f) && !own.has(foldKey(f)) ? '' : asCell(getJobField(j, f)))),
      j.code, j.title, JOB_STATUS.find((s) => s.key === j.status)?.label ?? j.status, PRIORITY[j.priority].label,
      uname(j.ownerId), j.memberIds.map(uname).filter(Boolean).join(', '),
      j.steps.map((s) => `${s.done ? '[x]' : '[ ]'} ${s.title}`).join('\n'),
    ] as Cell[];
  });
  const dateCols = headers.map((h, i) => (fieldBinding(h) === 'startDate' || fieldBinding(h) === 'dueDate' ? i : -1)).filter((i) => i >= 0);
  const wide = headers.map((h, i) => (/notlar|yapilacak|sorular|ozel sart|dikkat|son durum|adimlar/.test(foldKey(h)) ? i : -1)).filter((i) => i >= 0);
  return { headers, rows, dateCols, wide };
}

// ---------------- İçe aktarma ----------------
export interface JobImportPlan { jobs: Job[]; created: number; updated: number; newTypes: string[]; unmatchedFirms: string[]; errors: { row: number; msg: string }[] }

const STATUS_BY_LABEL = new Map(JOB_STATUS.flatMap((s) => [[foldKey(s.label), s.key], [s.key, s.key]] as [string, Job['status']][]));
const PRIORITY_BY_LABEL = new Map((Object.entries(PRIORITY) as [Job['priority'], { label: string }][]).flatMap(([k, v]) => [[foldKey(v.label), k], [k, k]] as [string, Job['priority']][]));

/**
 * Excel satırlarını işlere çevirir. Eşleştirme: "İş No" varsa onunla; yoksa DİİB'de firma + Belge No,
 * diğer işlerde firma + hizmet. Eşleşen iş güncellenir, diğerleri yeni iş olarak açılır.
 * @param defaultType "Hizmetin adı" sütunu yoksa kullanılacak tür (DİİB listesi için "DİİB")
 */
export function planJobImport(db: Database, rows: Record<string, string>[], defaultType: string, me: string, parseDate: (s: string) => string | null): JobImportPlan {
  const types = [...db.lists.jobTypes];
  const newTypes: string[] = [];
  const unmatched = new Set<string>();
  const errors: JobImportPlan['errors'] = [];
  const out: Job[] = [];
  let created = 0, updated = 0;
  const ts = new Date().toISOString();
  const userId = (name: string) => { const k = foldKey(name); return k ? db.users.find((u) => foldKey(u.name) === k || foldKey(u.email) === k)?.id : undefined; };
  const pending = db.jobs;
  const used = new Set<string>();

  rows.forEach((r, i) => {
    const rowNo = i + 2;
    const get = (h: string) => { const k = foldKey(h); const key = Object.keys(r).find((x) => foldKey(x) === k); return key ? (r[key] ?? '').trim() : ''; };
    const has = (h: string) => Object.keys(r).some((x) => foldKey(x) === foldKey(h));
    const firm = get(FIRM_FIELD) || get('Firma');
    const service = get('Hizmetin adı') || get('Tür') || get('İş türü');
    let type = defaultType;
    if (service) {
      const m = matchJobType(service, types);
      if (m) type = m;
      else { type = service.replace(/\s+/g, ' ').trim(); types.splice(Math.max(0, types.length - 1), 0, type); newTypes.push(type); }
    }
    const code = get('İş No');
    const tpl = templateOf(db.lists, type);
    const belge = get('Belge No');
    const ref = firm ? findCompany(db, firm) : undefined;
    if (firm && !ref) unmatched.add(firm);
    if (!firm && !code && !belge && !get('İş başlığı')) { errors.push({ row: rowNo, msg: 'FİRMA boş; satır atlandı.' }); return; }

    const sameFirm = (j: Job) => (ref ? j.related?.id === ref.id : foldKey(firmName(db, j)) === foldKey(firm));
    const existing = (code && pending.find((j) => j.code === code))
      || (!code && isDiibType(type) && belge ? pending.find((j) => j.type === type && sameFirm(j) && foldKey(getJobField(j, 'Belge No')) === foldKey(belge)) : undefined)
      || (!code && !isDiibType(type) ? pending.find((j) => j.type === type && sameFirm(j) && !used.has(j.id)) : undefined);
    if (code && !existing) errors.push({ row: rowNo, msg: `İş No “${code}” bulunamadı; yeni iş olarak açılacak.` });

    if (existing) used.add(existing.id);
    const base: Job = existing ? { ...existing, fields: { ...existing.fields } } : {
      id: uid('j_'), code: '', title: '', type, status: 'new', priority: 'medium', ownerId: me, memberIds: [], fields: {}, steps: tpl.steps.map((t) => ({ id: uid('js_'), title: t, done: false })),
      comments: [], createdBy: me, createdAt: ts, updatedAt: ts,
    };
    const j = base;
    j.type = type;
    if (ref) { j.related = ref; delete j.fields[FIRM_FIELD]; } else if (firm) { j.related = undefined; j.fields[FIRM_FIELD] = firm; }

    // Şablon sütunları + dosyada bulunan diğer sütunlar (bilinen CRM sütunları hariç)
    const known = new Set([FIRM_FIELD, 'Firma', 'Hizmetin adı', 'Tür', 'İş türü', ...JOB_EXTRA_HEADERS].map(foldKey));
    const cols = Object.keys(r).filter((h) => h.trim() && !known.has(foldKey(h)));
    for (const h of cols) {
      const v = (r[h] ?? '').trim();
      const label = tpl.fields.find((f) => foldKey(f) === foldKey(h)) ?? h.trim();
      const b = fieldBinding(label);
      if (b === 'startDate' || b === 'dueDate') {
        if (!v) { if (existing && tpl.fields.some((f) => foldKey(f) === foldKey(h))) j[b] = undefined; continue; }
        const d = parseDate(v);
        if (d) j[b] = d; else { errors.push({ row: rowNo, msg: `${h}: “${v}” tarih olarak okunamadı (gg.aa.yyyy).` }); j.fields[label] = v; }
      } else if (b === 'description') j.description = v || undefined;
      else {
        // Var olan alan adı korunur (ör. eski "Belge no" yazımı), yoksa şablondaki ad kullanılır
        const prevKey = Object.keys(j.fields).find((x) => foldKey(x) === foldKey(label));
        if (v || prevKey) j.fields[prevKey ?? label] = v;
      }
    }
    if (has('İş başlığı') && get('İş başlığı')) j.title = get('İş başlığı');
    if (!j.title) j.title = [isDiibType(type) ? (belge ? `DİİB ${belge}` : 'DİİB') : type, firm].filter(Boolean).join(' – ');
    const st = get('İş durumu'); if (st) { const k = STATUS_BY_LABEL.get(foldKey(st)); if (k) j.status = k; else errors.push({ row: rowNo, msg: `İş durumu “${st}” tanınmadı.` }); }
    const pr = get('Öncelik'); if (pr) { const k = PRIORITY_BY_LABEL.get(foldKey(pr)); if (k) j.priority = k; }
    const owner = get('Sorumlu'); if (owner) { const u = userId(owner); if (u) j.ownerId = u; else errors.push({ row: rowNo, msg: `Sorumlu “${owner}” kullanıcılar arasında yok.` }); }
    const team = get('Ekip'); if (has('Ekip')) j.memberIds = team.split(/[,;\n]/).map((x) => userId(x)).filter((x): x is string => !!x && x !== j.ownerId);
    const steps = get('Adımlar');
    if (steps) {
      const parsed = steps.split('\n').map((s) => s.trim()).filter(Boolean).map((s) => ({ done: /^\[x\]/i.test(s), title: s.replace(/^\[[ x]?\]\s*/i, '') }));
      j.steps = parsed.map((p) => { const prev = j.steps.find((s) => s.title === p.title); return prev ? { ...prev, done: p.done, doneAt: p.done ? prev.doneAt ?? ts : undefined } : { id: uid('js_'), title: p.title, done: p.done, doneAt: p.done ? ts : undefined }; });
    }
    if (existing && sameRecord(existing, j)) return;
    j.updatedAt = ts;
    if (existing) updated++; else created++;
    out.push(j);
  });
  return { jobs: out, created, updated, newTypes, unmatchedFirms: [...unmatched], errors };
}
