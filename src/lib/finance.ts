// ---------------------------------------------------------------------------
// Cari hesap çekirdeği: firma adı eşleştirme, cari bakiye ve ekstre hesabı,
// muhasebe Excel'leriyle aynı biçimde dışa aktarma.
// ---------------------------------------------------------------------------
import type { Customer, Invoice, Receipt } from '@/data/types';
import { BANK_ACCOUNTS } from './constants';

const TR_MAP: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
/** Unvanlarda ayırt edici olmayan kelimeler (A.Ş., Ltd. Şti., San. ve Tic. …) */
const LEGAL = new Set([
  'as', 'anonim', 'sirketi', 'sirket', 'sti', 'ltd', 'limited', 'san', 'sanayi', 'tic', 'ticaret', 've', 'ith', 'ihr',
  'ithalat', 'ihracat', 'dis', 'pazarlama', 'paz', 'ltdsti', 'co', 'inc', 'gmbh', 'llc', 'ltdsti',
]);

/** Firma adı karşılaştırma anahtarı: "İSBA TARIM ... A.Ş." → "isbatarim..." */
export function companyKey(s: string): string {
  const words = s.toLocaleLowerCase('tr-TR').replace(/[çğıiöşüâîû]/g, (c) => TR_MAP[c] ?? c)
    .replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 1 && !LEGAL.has(w));
  return words.join('');
}

export interface CustomerIndex { entries: { key: string; id: string }[]; byKey: Map<string, string> }

export function buildCustomerIndex(customers: Pick<Customer, 'id' | 'companyName' | 'aliases'>[]): CustomerIndex {
  const entries: { key: string; id: string }[] = [];
  for (const c of customers) {
    for (const n of [c.companyName, ...(c.aliases ?? [])]) {
      const key = companyKey(n);
      if (key) entries.push({ key, id: c.id });
    }
  }
  return { entries, byKey: new Map(entries.map((e) => [e.key, e.id])) };
}

/** Önce birebir, sonra tek anlamlı önek eşleşmesi ("İSBA" → "İSBA Tarım Ürünleri…"). */
export function matchCustomer(name: string, idx: CustomerIndex): { id?: string; how: 'exact' | 'prefix' | 'none' } {
  const k = companyKey(name);
  if (!k) return { how: 'none' };
  const exact = idx.byKey.get(k);
  if (exact) return { id: exact, how: 'exact' };
  if (k.length < 3) return { how: 'none' };
  const ids = new Set(idx.entries.filter((e) => e.key.length >= 3 && (e.key.startsWith(k) || k.startsWith(e.key))).map((e) => e.id));
  return ids.size === 1 ? { id: [...ids][0], how: 'prefix' } : { how: 'none' };
}

// ---------------- Cari hesaplar ----------------
export interface Account {
  key: string;
  customerId?: string;
  name: string;
  /** Dosyalarda geçen farklı yazımlar */
  names: string[];
  opening: number;
  invoiced: number;
  paid: number;
  balance: number;
  invoices: Invoice[];
  receipts: Receipt[];
  lastInvoice?: string;
  lastPayment?: string;
}

export const accountPath = (key: string) => `/finance/accounts/${encodeURIComponent(key)}`;

/**
 * Faturaları ve tahsilatları carilere toplar. Müşteriye bağlı kayıtlar müşteri
 * carisine, bağlı olmayanlar alıcı adına göre gruplanır. `asOf` verilirse o
 * tarihe kadarki hareketler hesaba katılır ("tarih itibariyle").
 */
export function buildAccounts(customers: Customer[], invoices: Invoice[], receipts: Receipt[], asOf?: string): Account[] {
  const custMap = new Map(customers.map((c) => [c.id, c]));
  const map = new Map<string, Account>();
  const get = (key: string, name: string, customerId?: string) => {
    let a = map.get(key);
    if (!a) {
      a = { key, customerId, name, names: [], opening: 0, invoiced: 0, paid: 0, balance: 0, invoices: [], receipts: [] };
      map.set(key, a);
    }
    return a;
  };
  const addName = (a: Account, n: string) => { if (n && !a.names.includes(n)) a.names.push(n); };
  const resolve = (customerId: string | undefined, name: string, allowPrefix: boolean) => {
    if (customerId && custMap.has(customerId)) return get(`c:${customerId}`, custMap.get(customerId)!.companyName, customerId);
    const k = companyKey(name) || name.trim().toLowerCase() || '?';
    const direct = map.get(`n:${k}`);
    if (direct || !allowPrefix || k.length < 3) return direct ?? get(`n:${k}`, name.trim() || 'Adı belirtilmemiş');
    const cands = [...map.values()].filter((a) => !a.customerId && (a.key.slice(2).startsWith(k) || k.startsWith(a.key.slice(2))));
    return cands.length === 1 ? cands[0] : get(`n:${k}`, name.trim());
  };

  for (const i of invoices) {
    if (asOf && i.invoiceDate > asOf) continue;
    const a = resolve(i.customerId, i.buyerName, false);
    addName(a, i.buyerName);
    a.invoices.push(i);
    if (i.kind === 'opening') a.opening += i.amount; else a.invoiced += i.amount;
    if (i.kind === 'invoice' && (!a.lastInvoice || i.invoiceDate > a.lastInvoice)) a.lastInvoice = i.invoiceDate;
  }
  for (const r of receipts) {
    if (asOf && r.date > asOf) continue;
    const a = resolve(r.customerId, r.payerName, true);
    addName(a, r.payerName);
    a.receipts.push(r);
    a.paid += r.amount;
    if (!a.lastPayment || r.date > a.lastPayment) a.lastPayment = r.date;
  }
  for (const a of map.values()) {
    a.balance = round2(a.opening + a.invoiced - a.paid);
    // Müşteriye bağlı olmayan carilerde en uzun (tam unvan) yazımı göster
    if (!a.customerId && a.names.length) a.name = [...a.names].sort((x, y) => y.length - x.length)[0];
  }
  return [...map.values()];
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export interface StatementRow {
  id: string;
  date: string;
  type: 'opening' | 'invoice' | 'receipt';
  doc: string;
  detail: string;
  debit: number;
  credit: number;
  balance: number;
  source: Invoice | Receipt;
}

/** Cari ekstre: tarih sırasıyla borç (fatura), alacak (tahsilat) ve yürüyen bakiye. */
export function buildStatement(a: Account): StatementRow[] {
  const rows: Omit<StatementRow, 'balance'>[] = [
    ...a.invoices.map((i) => ({
      id: i.id, date: i.invoiceDate, type: i.kind === 'opening' ? 'opening' as const : 'invoice' as const,
      doc: i.kind === 'opening' ? 'Devir bakiyesi' : i.invoiceNo, detail: i.kind === 'opening' ? (i.note ?? '') : (i.scenario ?? ''),
      debit: i.amount, credit: 0, source: i,
    })),
    ...a.receipts.map((r) => ({ id: r.id, date: r.date, type: 'receipt' as const, doc: 'Tahsilat', detail: r.account ?? '', debit: 0, credit: r.amount, source: r })),
  ];
  const order = { opening: 0, invoice: 1, receipt: 2 };
  rows.sort((x, y) => (x.type === 'opening') !== (y.type === 'opening') ? order[x.type] - order[y.type] : x.date.localeCompare(y.date) || order[x.type] - order[y.type]);
  let bal = 0;
  return rows.map((r) => { bal = round2(bal + r.debit - r.credit); return { ...r, balance: bal }; });
}

/** Kayıtlı hesap adları + varsayılanlar (Ödenen hesap önerileri) */
export const accountOptions = (receipts: Receipt[]) => {
  const set = new Set(BANK_ACCOUNTS);
  receipts.forEach((r) => r.account && set.add(r.account));
  return [...set];
};

/** "Kuvettürk", "kuveyt turk" → "Kuveyt Türk" gibi bilinen yazımları tek biçime getirir. */
export function normalizeBankAccount(s: string, known: string[]): string {
  const t = s.trim().replace(/\s+/g, ' ');
  if (!t) return '';
  const k = companyKey(t).replace(/bankasi|bank$/g, '');
  const aliases: Record<string, string> = { kuvetturk: 'Kuveyt Türk', kuveytturk: 'Kuveyt Türk', kuveyt: 'Kuveyt Türk', halk: 'Halkbank', halkbank: 'Halkbank' };
  if (aliases[k]) return aliases[k];
  return known.find((x) => companyKey(x).replace(/bankasi|bank$/g, '') === k) ?? t;
}

// ---------------- Excel çıktıları ----------------
async function loadExcel() {
  const mod = await import('exceljs');
  return (mod.default ?? mod) as typeof import('exceljs');
}
const saveBlob = (blob: Blob, filename: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const MONEY = '#,##0.00';
const asDate = (iso?: string) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const trDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

type Col = { header: string; width: number; kind?: 'money' | 'date' | 'text' };
async function simpleSheet(filename: string, sheet: string, cols: Col[], rows: (string | number | Date | null)[][], totals?: (string | number | null)[]) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GümrükCRM';
  const ws = wb.addWorksheet(sheet, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.header, width: c.width }));
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  rows.forEach((r) => ws.addRow(r));
  if (totals) { const t = ws.addRow(totals); t.font = { bold: true }; }
  cols.forEach((c, i) => {
    if (c.kind === 'money') ws.getColumn(i + 1).numFmt = MONEY;
    if (c.kind === 'date') ws.getColumn(i + 1).numFmt = 'dd.mm.yyyy';
    if (c.kind === 'text') ws.getColumn(i + 1).numFmt = '@';
  });
  saveBlob(new Blob([await wb.xlsx.writeBuffer()], { type: XLSX_TYPE }), filename);
}

/** "cari bakiye takibi" biçimi: Alıcı Adı · Fatura Toplamı · Ödeme Toplamı · Fark / Bakiye */
export function exportBalancesXlsx(accounts: Account[], asOf: string) {
  const sum = (f: (a: Account) => number) => round2(accounts.reduce((s, a) => s + f(a), 0));
  return simpleSheet(`cari-bakiye-${asOf}.xlsx`, 'cari bakiye takibi', [
    { header: 'Alıcı Adı', width: 70 }, { header: 'Fatura Toplamı', width: 16, kind: 'money' },
    { header: 'Ödeme Toplamı', width: 16, kind: 'money' }, { header: 'Fark / Bakiye', width: 16, kind: 'money' },
  ], accounts.map((a) => [a.name, round2(a.opening + a.invoiced), a.paid, a.balance]),
  ['TOPLAM', sum((a) => a.opening + a.invoiced), sum((a) => a.paid), sum((a) => a.balance)]);
}

/** "kesilen faturalar" biçimi */
export function exportInvoicesXlsx(rows: Invoice[], nameOf: (i: Invoice) => string) {
  return simpleSheet(`kesilen-faturalar-${new Date().toISOString().slice(0, 10)}.xlsx`, 'kesilen faturalar', [
    { header: 'Alıcı Adı', width: 60 }, { header: 'Fatura Numarası', width: 20, kind: 'text' }, { header: 'Fatura Tarihi', width: 13, kind: 'date' },
    { header: 'Oluşturma Tarihi', width: 16, kind: 'date' }, { header: 'Senaryo', width: 15 }, { header: 'Tutar', width: 15, kind: 'money' },
  ], rows.map((i) => [nameOf(i), i.kind === 'opening' ? '' : i.invoiceNo, asDate(i.invoiceDate), asDate(i.createdDate), i.kind === 'opening' ? 'DEVİR' : i.scenario ?? '', i.amount]),
  ['TOPLAM', null, null, null, null, round2(rows.reduce((s, i) => s + i.amount, 0))]);
}

/** "firma ödemeleri takibi" biçimi */
export function exportReceiptsXlsx(rows: Receipt[], nameOf: (r: Receipt) => string) {
  return simpleSheet(`firma-odemeleri-${new Date().toISOString().slice(0, 10)}.xlsx`, 'firma ödemeleri takibi', [
    { header: 'Firma', width: 60 }, { header: 'Miktar', width: 15, kind: 'money' }, { header: 'Ödeme tarihi', width: 14, kind: 'date' }, { header: 'Ödenen hesap', width: 16 },
  ], rows.map((r) => [nameOf(r), r.amount, asDate(r.date), r.account ?? '']),
  ['TOPLAM', round2(rows.reduce((s, r) => s + r.amount, 0)), null, null]);
}

/**
 * Firma carisi "tarih itibariyle": solda faturalar, sağda yapılan ödemeler,
 * altta toplamlar ve BAKİYE (muhasebenin kullandığı cari sayfası düzeni).
 */
export async function exportStatementXlsx(a: Account, asOf: string) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GümrükCRM';
  const ws = wb.addWorksheet('Cari', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.columns = [{ width: 60 }, { width: 20 }, { width: 13 }, { width: 14 }, { width: 4 }, { width: 14 }, { width: 14 }, { width: 18 }];
  const title = ws.getCell('A1');
  title.value = `${a.name.toLocaleUpperCase('tr-TR')} CARİSİ - ${trDate(asOf)} itibariyle`;
  title.font = { bold: true, size: 13 };
  ws.getRow(2).values = ['Alıcı Adı', 'Fatura Numarası', 'Fatura Tarihi', 'Tutar-TL', '', 'YAPILAN ÖDEMELER'];
  ws.getRow(3).values = ['', '', '', '', '', 'Ödeme tarihi', 'Miktar-TL', 'Ödenen hesap'];
  ws.mergeCells('F2:H2');
  [2, 3].forEach((r) => { ws.getRow(r).font = { bold: true }; });
  ws.getCell('F2').alignment = { horizontal: 'center' };

  const inv = [...a.invoices].sort((x, y) => (x.kind === 'opening' ? -1 : y.kind === 'opening' ? 1 : x.invoiceDate.localeCompare(y.invoiceDate)));
  const rec = [...a.receipts].sort((x, y) => x.date.localeCompare(y.date));
  const n = Math.max(inv.length, rec.length, 1);
  const first = 4;
  for (let k = 0; k < n; k++) {
    const row = ws.getRow(first + k);
    const i = inv[k]; const r = rec[k];
    if (i) {
      row.getCell(1).value = i.kind === 'opening' ? (i.note || 'Devreden bakiye') : (i.buyerName || a.name);
      row.getCell(2).value = i.kind === 'opening' ? '' : i.invoiceNo;
      row.getCell(3).value = i.kind === 'opening' ? null : trDate(i.invoiceDate);
      row.getCell(4).value = i.amount;
    }
    if (r) {
      row.getCell(6).value = asDate(r.date);
      row.getCell(7).value = r.amount;
      row.getCell(8).value = r.account ?? '';
    }
  }
  const last = first + n - 1;
  const tot = ws.getRow(last + 1);
  tot.getCell(1).value = 'TOPLAM';
  tot.getCell(4).value = { formula: `SUM(D${first}:D${last})`, result: round2(a.opening + a.invoiced) };
  tot.getCell(7).value = { formula: `SUM(G${first}:G${last})`, result: a.paid };
  tot.font = { bold: true };
  const bal = ws.getRow(last + 3);
  bal.getCell(5).value = 'BAKİYE';
  bal.getCell(7).value = { formula: `D${last + 1}-G${last + 1}`, result: a.balance };
  bal.font = { bold: true };
  ws.getColumn(4).numFmt = MONEY;
  ws.getColumn(7).numFmt = MONEY;
  ws.getColumn(6).numFmt = 'dd.mm.yyyy';
  const safe = companyKey(a.name).slice(0, 30) || 'cari';
  saveBlob(new Blob([await wb.xlsx.writeBuffer()], { type: XLSX_TYPE }), `cari-${safe}-${asOf}.xlsx`);
}
