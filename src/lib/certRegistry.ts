// ---------------------------------------------------------------------------
// Sertifikaya sahip firmalar listesi (örn. DİİB: "D1" belge listesi).
// Bu listeler on binlerce satır olabildiği için localStorage'daki ana veritabanında
// değil, IndexedDB'de sertifika koduna göre tutulur. CRM müşterilerinden bağımsızdır.
// ---------------------------------------------------------------------------
import { useEffect, useSyncExternalStore } from 'react';
import type { CertificateDef, Customer, Lead } from '@/data/types';
import { CITIES } from './constants';
import { parseFlexibleDate, parseFlexibleNumber } from './bulk';
import { foldKey } from './jobSheets';
import type { Cell, Row, SheetData } from './sheets';
import { uid } from './utils';

export interface CertHolder {
  id: string;
  docNo: string;
  docDate?: string;
  companyName: string;
  address: string;
  taxOffice: string;
  taxNumber: string;
  sector: string;
  exportUsd?: number;
  importUsd?: number;
  /** Şablonda olmayan ek sütunlar (başlık → değer) */
  extra?: Record<string, string>;
}
export type Registry = Record<string, CertHolder[]>;

// ---------------- Depolama ----------------
const DB_NAME = 'gumruk-crm-registry';
const STORE = 'holders';
let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbPromise = null; reject(req.error); };
  }));
}
async function run(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => void): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    fn(t.objectStore(STORE));
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

let cache: Registry | null = null;
let loading: Promise<Registry> | null = null;
const listeners = new Set<() => void>();
const publish = (next: Registry) => { cache = next; listeners.forEach((l) => l()); };

export function loadRegistry(): Promise<Registry> {
  if (cache) return Promise.resolve(cache);
  return (loading ??= (async () => {
    try {
      const out: Registry = {};
      await run('readonly', (s) => {
        const req = s.openCursor();
        req.onsuccess = () => { const c = req.result; if (c) { out[String(c.key)] = c.value as CertHolder[]; c.continue(); } };
      });
      publish(out);
      return out;
    } finally { loading = null; }
  })());
}
export const registryNow = (): Registry => cache ?? {};

/** Listeleri okur; yüklenene kadar null döner. */
export function useRegistry(): Registry | null {
  useEffect(() => { loadRegistry().catch(() => publish({})); }, []);
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => cache);
}

/** Bir sertifikanın listesini yazar (önce diske, başarılıysa ekrana). */
export async function saveHolders(code: string, list: CertHolder[]): Promise<void> {
  await loadRegistry();
  await run('readwrite', (s) => { if (list.length) s.put(list, code); else s.delete(code); });
  const next = { ...registryNow() };
  if (list.length) next[code] = list; else delete next[code];
  publish(next);
}
export async function renameHolders(from: string, to: string): Promise<void> {
  const list = (await loadRegistry())[from];
  if (from === to || !list) return;
  await saveHolders(to, list);
  await saveHolders(from, []);
}
export async function replaceRegistry(reg: Registry): Promise<void> {
  await loadRegistry().catch(() => undefined);
  await run('readwrite', (s) => { s.clear(); Object.entries(reg).forEach(([k, v]) => { if (v.length) s.put(v, k); }); });
  publish({ ...reg });
}

// ---------------- Ayrıştırma ----------------
/** "MALTEPE - 4990422415" / "KÜÇÜKÇEKMECE V. D.-8441215489" → vergi dairesi + no */
export function splitTax(v: string): { taxOffice: string; taxNumber: string } {
  const s = v.replace(/\s+/g, ' ').trim();
  const m = s.match(/^(.*?)[\s\-–:/]*(\d{8,11})\D*$/);
  if (!m) return { taxOffice: s, taxNumber: '' };
  return { taxOffice: m[1].replace(/\s*V\.?\s*D\.?\s*$/i, '').replace(/[\s\-–]+$/, ''), taxNumber: m[2] };
}
/** "24-Ana metal", "24 - Ana metal" → "24- Ana metal" (aynı sektör tek yazımda toplanır) */
export function normSector(v: string): string {
  const s = v.replace(/\s+/g, ' ').trim();
  const m = s.match(/^(\d{1,2})\s*[-–]\s*(.+)$/);
  return m ? `${m[1].padStart(2, '0')}- ${m[2]}` : s;
}
const CITY_BY_KEY = new Map([...CITIES.map((c) => [foldKey(c), c] as const), ['icel', 'Mersin'] as const, ['izmit', 'Kocaeli'] as const, ['k maras', 'Kahramanmaraş'] as const]);
const CITY_RE = new RegExp(`\\b(${[...CITY_BY_KEY.keys()].join('|')})\\b(?! (?:cad|cd|caddesi|sok|sk|sokak|mah|mh|mahallesi|bul|blv|bulvari|yolu|asfalti|karayolu)\\b)`, 'g');
const cityCache = new Map<string, string>();
/** Adresin sonunda geçen ili bulur */
export function cityOf(address: string): string {
  let c = cityCache.get(address);
  if (c === undefined) {
    const hits = foldKey(address).match(CITY_RE);
    c = hits ? CITY_BY_KEY.get(hits[hits.length - 1]) ?? '' : '';
    cityCache.set(address, c);
  }
  return c;
}
/** Unvan karşılaştırması: "SAN. VE TİC. LTD. ŞTİ." ile "SANAYİ VE TİCARET LİMİTED ŞİRKETİ" aynı sayılır */
export const nameKey = (s: string) => foldKey(s).replace(/\b(a s|as|ltd|sti|san|sanayi|sanayii|tic|ticaret|ve|limited|sirketi|sirket|anonim)\b/g, ' ').replace(/\s+/g, ' ').trim();

const parseUsd = (v: string): number | null => {
  const s = v.replace(/[$\s]|USD/gi, '');
  // Excel'deki sayı hücreleri noktalı ondalık gelir (120981.5)
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : parseFlexibleNumber(s);
};

// ---------------- Excel ----------------
const H = { no: 'SIRA', doc: 'BELGE NO', date: 'BELGE TARİHİ', name: 'FİRMA ÜNVANI', addr: 'ADRES', tax: 'VERGİ DAİRESİ / VERGİ NO', sector: 'SEKTÖR', exp: 'ÖNGÖRÜLEN İHRACAT ($)', imp: 'ÖNGÖRÜLEN İTHALAT ($)', id: 'Kayıt No' };
const isDiib = (code: string) => foldKey(code) === 'diib';
const baseHeaders = (trade: boolean) => [H.no, H.doc, H.date, H.name, H.addr, H.tax, H.sector, ...(trade ? [H.exp, H.imp] : [])];

type FieldKey = 'doc' | 'date' | 'name' | 'addr' | 'tax' | 'taxOffice' | 'taxNo' | 'sector' | 'exp' | 'imp' | 'id' | 'skip';
const ALIASES: Record<FieldKey, string[]> = {
  doc: ['belge no', 'belge numarasi', 'sertifika no', 'sertifika numarasi', 'dib no', 'diib no'],
  date: ['belge tarihi', 'sertifika tarihi', 'tarih', 'tarihi'],
  name: ['firma unvani', 'firma adi', 'firma', 'unvan', 'unvani', 'sirket adi', 'sirket unvani'],
  addr: ['adres', 'firma adresi', 'adresi'],
  tax: ['vergi dairesi vergi no', 'vergi dairesi ve no', 'vergi dairesi ve vergi no', 'vergi dairesi no'],
  taxOffice: ['vergi dairesi'],
  taxNo: ['vergi no', 'vergi numarasi', 'vkn', 'vkn tckn', 'vergi kimlik no'],
  sector: ['sektor', 'sektoru'],
  exp: ['ongorulen ihracat', 'ihracat', 'ongorulen ihracat usd'],
  imp: ['ongorulen ithalat', 'ithalat', 'ongorulen ithalat usd'],
  id: ['kayit no'],
  skip: ['sira', 'sira no', 'sertifika', 'no', 'crm durumu', 'bizden aldigi hizmetler'],
};
const FIELD_BY_KEY = new Map((Object.entries(ALIASES) as [FieldKey, string[]][]).flatMap(([f, l]) => l.map((a) => [a, f] as const)));

/** Sertifikanın firma listesini Excel tablosuna çevirir; list boşsa boş şablon olur. */
export function holdersSheet(groups: { cert?: string; code: string; list: CertHolder[] }[], opts: { withCert?: boolean; withId?: boolean } = {}): SheetData {
  const trade = groups.some((g) => isDiib(g.code) || g.list.some((x) => x.exportUsd !== undefined || x.importUsd !== undefined));
  const extras = [...new Set(groups.flatMap((g) => g.list.flatMap((x) => Object.keys(x.extra ?? {}))))];
  const headers = [...(opts.withCert ? ['SERTİFİKA'] : []), ...baseHeaders(trade), ...extras, ...(opts.withId ? [H.id] : [])];
  const rows: Cell[][] = groups.flatMap((g) => g.list.map((x, i): Cell[] => [
    ...(opts.withCert ? [g.cert ?? g.code] : []),
    i + 1, x.docNo, x.docDate ? new Date(`${x.docDate}T00:00:00Z`) : null, x.companyName, x.address, [x.taxOffice, x.taxNumber].filter(Boolean).join(' - '), x.sector,
    ...(trade ? [x.exportUsd ?? null, x.importUsd ?? null] : []),
    ...extras.map((k) => x.extra?.[k] ?? null), ...(opts.withId ? [x.id] : []),
  ]));
  const at = (h: string) => headers.indexOf(h);
  return { headers, rows, dateCols: [at(H.date)], moneyCols: trade ? [at(H.exp), at(H.imp)] : [], wide: [at(H.addr)] };
}

/** Boş şablon + doldurma açıklaması ve örnek satır (örnek ayrı sayfada olduğu için içe aktarılmaz) */
export function templateSheets(cert: CertificateDef): { title: string; data: SheetData }[] {
  const trade = isDiib(cert.code);
  const sample: Cell[] = ['1', trade ? '2026/D1-00000' : 'BELGE-0001', '15.01.2026', 'ÖRNEK FİRMA SANAYİ VE TİCARET A.Ş.', 'Örnek Mah. Örnek Cad. No:1 - Başakşehir / İSTANBUL', 'İKİTELLİ - 1234567890', '24- Ana metal sanayii', '1500000', '750000'];
  const help = ['Boş bırakılabilir; içe aktarırken kullanılmaz.', 'Belge numarası. Aynı numara tekrar yüklenirse yeni satır açılmaz, mevcut kayıt güncellenir.', 'GG.AA.YYYY', 'Zorunlu.', 'İl, adresin sonundan otomatik bulunur (… / İSTANBUL).', 'Vergi dairesi - vergi no', 'Sektör kodu ve adı', 'ABD doları', 'ABD doları'];
  return [
    { title: cert.short, data: holdersSheet([{ code: cert.code, list: [] }]) },
    { title: 'Açıklama', data: { headers: ['Sütun', 'Açıklama', 'Örnek'], rows: baseHeaders(trade).map((h, i) => [h, help[i], sample[i]]), wide: [1, 2] } },
  ];
}

export interface HolderPlan { list: CertHolder[]; created: number; updated: number; skipped: number; errors: { row: number; msg: string }[]; notes: string[] }
const same = (a: CertHolder, b: CertHolder) => {
  const s = (x: CertHolder) => JSON.stringify([x.docNo, x.docDate ?? '', x.companyName, x.address, x.taxOffice, x.taxNumber, x.sector, x.exportUsd ?? '', x.importUsd ?? '', Object.entries(x.extra ?? {}).filter(([, v]) => v).sort(([m], [n]) => (m < n ? -1 : 1))]);
  return s(a) === s(b);
};

/** Excel satırlarını mevcut listeyle karşılaştırır. Eşleşme: Kayıt No → Belge No → (belge no yoksa) vergi no / unvan. */
export function planHolders(prev: CertHolder[], rows: Row[], rowNo: (i: number) => number = (i) => i + 2): HolderPlan {
  const out: HolderPlan = { list: [...prev], created: 0, updated: 0, skipped: 0, errors: [], notes: [] };
  if (!rows.length) return out;
  const cols = new Map<string, FieldKey | undefined>();
  for (const h of new Set(rows.flatMap((r) => Object.keys(r)))) cols.set(h, FIELD_BY_KEY.get(foldKey(h)));
  if (![...cols.values()].includes('name')) {
    out.errors.push({ row: 1, msg: '“FİRMA ÜNVANI” sütunu bulunamadı. Şablonu indirip aynı başlıkları kullanın.' });
    out.skipped = rows.length;
    return out;
  }
  const looseKey = (x: CertHolder) => x.taxNumber || nameKey(x.companyName);
  const byId = new Map<string, number>(), byDoc = new Map<string, number>(), byFirm = new Map<string, number>();
  const index = (x: CertHolder, i: number) => { byId.set(x.id, i); if (x.docNo) byDoc.set(foldKey(x.docNo), i); else byFirm.set(looseKey(x), i); };
  out.list.forEach(index);
  const touched = new Map<number, 'new' | 'upd' | 'same'>();
  let repeated = 0, noTax = 0;
  const extraCols = [...cols].filter(([, f]) => !f).map(([h]) => h);
  rows.forEach((r, i) => {
    const got: Partial<Record<FieldKey, string>> = {};
    const extra: Record<string, string> = {};
    for (const [h, v] of Object.entries(r)) { const f = cols.get(h); if (f) got[f] = v.trim(); else if (v.trim()) extra[h.replace(/\s+/g, ' ')] = v.trim(); }
    if (!got.name) { out.skipped++; out.errors.push({ row: rowNo(i), msg: 'Firma ünvanı boş; satır atlandı.' }); return; }
    const tax = got.tax !== undefined ? splitTax(got.tax) : { taxOffice: got.taxOffice, taxNumber: got.taxNo?.replace(/\D/g, '') };
    const probe = { docNo: got.doc ?? '', taxNumber: tax.taxNumber ?? '', companyName: got.name } as CertHolder;
    const hit = (got.id ? byId.get(got.id) : undefined) ?? (probe.docNo ? byDoc.get(foldKey(probe.docNo)) : byFirm.get(looseKey(probe)));
    const old = hit === undefined ? undefined : out.list[hit];
    const next: CertHolder = old ? { ...old } : { id: uid('ch_'), docNo: '', companyName: '', address: '', taxOffice: '', taxNumber: '', sector: '' };
    // Dosyada olmayan sütunlar mevcut değeri değiştirmez
    next.companyName = got.name.replace(/\s+/g, ' ');
    if (got.doc !== undefined) next.docNo = got.doc;
    if (got.addr !== undefined) next.address = got.addr.replace(/\s+/g, ' ');
    if (tax.taxOffice !== undefined) next.taxOffice = tax.taxOffice;
    if (tax.taxNumber !== undefined) next.taxNumber = tax.taxNumber;
    if (got.sector !== undefined) next.sector = normSector(got.sector);
    if (got.date !== undefined) {
      const d = got.date ? parseFlexibleDate(got.date) : null;
      if (got.date && !d) out.errors.push({ row: rowNo(i), msg: `Tarih okunamadı: “${got.date}”.` }); else next.docDate = d ?? undefined;
    }
    for (const [f, k, label] of [['exp', 'exportUsd', 'İhracat'], ['imp', 'importUsd', 'İthalat']] as const) {
      const v = got[f]; if (v === undefined) continue;
      const n = v ? parseUsd(v) : null;
      if (v && n === null) out.errors.push({ row: rowNo(i), msg: `${label} tutarı okunamadı: “${v}”.` }); else next[k] = n ?? undefined;
    }
    if (extraCols.length) { const e = { ...next.extra, ...extra }; if (Object.keys(e).length) next.extra = e; }
    if (!next.taxNumber) noTax++;
    if (hit !== undefined && old) {
      if (touched.has(hit)) repeated++;
      const seen = touched.get(hit);
      if (same(old, next)) { if (!seen) touched.set(hit, 'same'); return; }
      out.list[hit] = next; index(next, hit);
      if (seen !== 'new' && seen !== 'upd') { touched.set(hit, 'upd'); out.updated++; }
    } else {
      out.list.push(next); index(next, out.list.length - 1); touched.set(out.list.length - 1, 'new'); out.created++;
    }
  });
  if (repeated) out.notes.push(`${repeated} satır dosyada tekrar ediyor; son satırdaki bilgi geçerli olur.`);
  if (noTax) out.notes.push(`${noTax} satırda vergi numarası yok; bu firmalar unvana göre gruplanır.`);
  if (extraCols.length) out.notes.push(`Şablonda olmayan sütunlar ek bilgi olarak saklanır: ${extraCols.join(', ')}`);
  return out;
}

// ---------------- Firma bazında görünüm ve CRM eşleşmesi ----------------
export interface HolderFirm {
  key: string; name: string; taxNumber: string; taxOffice: string; address: string; city: string; sector: string;
  docs: CertHolder[]; lastDate: string; exportUsd: number; importUsd: number;
}
const groupCache = new WeakMap<CertHolder[], HolderFirm[]>();
/** Belgeleri firmaya göre toplar (vergi no; yoksa unvan). Firma bilgisi en yeni belgeden alınır. */
export function groupFirms(list: CertHolder[]): HolderFirm[] {
  const hit = groupCache.get(list);
  if (hit) return hit;
  const out = buildGroups(list);
  groupCache.set(list, out);
  return out;
}
function buildGroups(list: CertHolder[]): HolderFirm[] {
  const map = new Map<string, CertHolder[]>();
  for (const x of list) { const k = x.taxNumber || nameKey(x.companyName) || x.id; const l = map.get(k); if (l) l.push(x); else map.set(k, [x]); }
  return [...map].map(([key, raw]) => {
    const docs = [...raw].sort((a, b) => (b.docDate ?? '').localeCompare(a.docDate ?? '') || b.docNo.localeCompare(a.docNo));
    const d = docs[0];
    return {
      key, name: d.companyName, taxNumber: d.taxNumber, taxOffice: d.taxOffice, address: d.address, city: cityOf(d.address), sector: d.sector, docs, lastDate: d.docDate ?? '',
      exportUsd: docs.reduce((a, x) => a + (x.exportUsd ?? 0), 0), importUsd: docs.reduce((a, x) => a + (x.importUsd ?? 0), 0),
    };
  });
}

export interface CrmMatch { type: 'customer' | 'lead'; id: string; marked: boolean }
/** Listedeki firmanın CRM'deki müşteri / aday kaydını bulan eşleştirici (vergi no, sonra unvan) */
export function crmMatcher(customers: Customer[], leads: Lead[], code: string): (f: HolderFirm) => CrmMatch | undefined {
  const byTax = new Map<string, CrmMatch>(), byName = new Map<string, { m: CrmMatch; tax: string }>();
  const add = (m: CrmMatch, tax: string, names: string[]) => {
    if (tax && !byTax.has(tax)) byTax.set(tax, m);
    for (const n of names) { const k = nameKey(n); if (k && !byName.has(k)) byName.set(k, { m, tax }); }
  };
  customers.forEach((c) => add({ type: 'customer', id: c.id, marked: (c.certificates ?? []).includes(code) }, (c.taxNumber ?? '').replace(/\D/g, ''), [c.companyName, ...(c.aliases ?? [])]));
  leads.filter((l) => !l.convertedCustomerId).forEach((l) => add({ type: 'lead', id: l.id, marked: (l.certificates ?? []).includes(code) }, '', [l.companyName]));
  return (f) => {
    const t = f.taxNumber ? byTax.get(f.taxNumber) : undefined;
    if (t) return t;
    const n = byName.get(nameKey(f.name));
    // Unvan aynı ama vergi numaraları farklıysa ayrı firmadır
    return n && !(n.tax && f.taxNumber && n.tax !== f.taxNumber) ? n.m : undefined;
  };
}

/**
 * Sertifika sahibi firmanın bizimle ilişkisi:
 *  potential → Excel listesinden geldi, henüz takibe alınmadı (potansiyel müşteri havuzu)
 *  lead      → Potansiyel Müşteriler'de takip ediliyor
 *  customer  → müşterimiz
 */
export type FirmStatus = 'potential' | 'lead' | 'customer';
export const FIRM_STATUS: Record<FirmStatus, { label: string; tone: 'warning' | 'purple' | 'primary' }> = {
  potential: { label: 'Potansiyel', tone: 'warning' },
  lead: { label: 'Takipteki aday', tone: 'purple' },
  customer: { label: 'Müşteri', tone: 'primary' },
};
export interface CertFirm extends HolderFirm {
  status: FirmStatus;
  crm?: CrmMatch;
  /** Bizden aldığı (aday ise ilgilendiği) hizmetler — sertifikadan bağımsızdır */
  serviceIds: string[];
}
/** Excel listesindeki firmalar + kartında bu sertifika işaretli müşteri ve adaylar; aynı firma tek satırdır. */
export function certFirms(list: CertHolder[], customers: Customer[], leads: Lead[], code: string): CertFirm[] {
  const match = crmMatcher(customers, leads, code);
  const cs = new Map(customers.map((c) => [c.id, c])), ls = new Map(leads.map((l) => [l.id, l]));
  const services = (m?: CrmMatch) => (!m ? [] : [...new Set(m.type === 'customer' ? cs.get(m.id)!.subscriptions.filter((x) => x.active).map((x) => x.packageId) : ls.get(m.id)!.interests.map((x) => x.packageId))]);
  const out: CertFirm[] = [];
  const byCrm = new Map<string, number>();
  for (const f of groupFirms(list)) {
    const m = match(f);
    const at = m && byCrm.get(m.id);
    if (at !== undefined) {
      // Aynı CRM kaydına denk gelen ikinci grup (ör. listede vergi no'su farklı yazılmış) tek satırda toplanır
      const p = out[at];
      const docs = [...p.docs, ...f.docs].sort((a, b) => (b.docDate ?? '').localeCompare(a.docDate ?? ''));
      out[at] = { ...p, docs, lastDate: docs[0].docDate ?? '', exportUsd: p.exportUsd + f.exportUsd, importUsd: p.importUsd + f.importUsd };
      continue;
    }
    if (m) byCrm.set(m.id, out.length);
    out.push({ ...f, status: m?.type ?? 'potential', crm: m, serviceIds: services(m) });
  }
  const own = (type: 'customer' | 'lead', x: Customer | Lead) => {
    if (byCrm.has(x.id) || !(x.certificates ?? []).includes(code)) return;
    const crm: CrmMatch = { type, id: x.id, marked: true };
    out.push({
      key: `crm:${x.id}`, name: x.companyName, taxNumber: 'taxNumber' in x ? x.taxNumber : '', taxOffice: 'taxOffice' in x ? x.taxOffice : '', address: x.address ?? '', city: x.city, sector: x.sector,
      docs: [], lastDate: '', exportUsd: 0, importUsd: 0, status: type, crm, serviceIds: services(crm),
    });
  };
  customers.forEach((c) => own('customer', c));
  leads.filter((l) => !l.convertedCustomerId).forEach((l) => own('lead', l));
  return out;
}
export const countFirms = (firms: CertFirm[]) => {
  const n = { potential: 0, lead: 0, customer: 0 };
  firms.forEach((f) => { n[f.status]++; });
  return n;
};
