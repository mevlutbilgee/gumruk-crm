// Teklif & sözleşme: tutar hesapları, değişkenli şablon doldurma, yazdırılabilir HTML.
import type { CompanySettings, Database, DocLine, EntityRef, SalesDocument } from '@/data/types';
import { customerContext, leadContext, makeHelpers, MESSAGE_VARS, renderTemplate, type MessageVar, type VarContext } from './messaging';
import { fmtDate, fmtMoney } from './utils';

/** Belgeye özel değişkenler (e-posta değişkenlerine ek olarak) */
export const DOC_VARS: MessageVar[] = [
  { key: 'hizmetTablosu', label: 'Hizmet / fiyat tablosu', example: '(tablo)', scope: 'all' },
  { key: 'belgeNo', label: 'Teklif / sözleşme no', example: 'TKL-2026-0001', scope: 'all' },
  { key: 'belgeTarihi', label: 'Belge tarihi', example: '14 Ara 2026', scope: 'all' },
  { key: 'gecerlilikTarihi', label: 'Geçerlilik tarihi', example: '13 Oca 2027', scope: 'all' },
  { key: 'araToplam', label: 'Ara toplam', example: '₺10.000,00', scope: 'all' },
  { key: 'kdvTutari', label: 'KDV tutarı', example: '₺2.000,00', scope: 'all' },
  { key: 'genelToplam', label: 'Genel toplam', example: '₺12.000,00', scope: 'all' },
];
export const ALL_DOC_VARS: MessageVar[] = [...DOC_VARS, ...MESSAGE_VARS.filter((v) => !['cariBakiye', 'gecikenTutar', 'sonrakiOdemeTarihi', 'sonrakiOdemeTutari'].includes(v.key))];

export const lineNet = (l: DocLine) => l.quantity * l.unitPrice * (1 - (l.discount || 0) / 100);
export function docTotals(d: Pick<SalesDocument, 'lines' | 'vatRate'>) {
  const subtotal = d.lines.reduce((a, l) => a + lineNet(l), 0);
  const vat = subtotal * (d.vatRate || 0) / 100;
  return { subtotal, vat, total: subtotal + vat };
}

/** İlgili kayda göre değişken değerleri (müşteri, aday veya kişi). */
export function contextFor(db: Database, related?: EntityRef): VarContext {
  const h = makeHelpers(db, false);
  if (related?.type === 'customer') { const c = db.customers.find((x) => x.id === related.id); if (c) return customerContext(c, h); }
  if (related?.type === 'lead') { const l = db.leads.find((x) => x.id === related.id); if (l) return leadContext(l, h); }
  const base: VarContext = { bugun: fmtDate(new Date().toISOString().slice(0, 10)), sirketAdi: db.company.name, sirketTelefon: db.company.phone, sirketEposta: db.company.email };
  if (related?.type === 'contact') {
    const c = db.contacts.find((x) => x.id === related.id);
    if (c) {
      const cur = c.employments.find((e) => e.current);
      return { ...base, firmaAdi: cur?.companyName || `${c.firstName} ${c.lastName}`, yetkili: `${c.firstName} ${c.lastName}`.trim(), unvan: cur?.title ?? '', eposta: c.email ?? '', telefon: c.phone ?? '', il: c.city ?? '', ilce: c.district ?? '', temsilci: h.userName(c.ownerId) };
    }
  }
  return base;
}

export function partyNameFor(db: Database, related?: EntityRef): string {
  return contextFor(db, related).firmaAdi ?? '';
}

const DOC_TOKEN = /\{\{\s*(belgeNo|belgeTarihi|gecerlilikTarihi|araToplam|kdvTutari|genelToplam)\s*\}\}/g;

/** Şablondaki değişkenleri doldurur; {{hizmetTablosu}} yazdırma anında tabloya çevrilmek üzere bırakılır. */
export function fillTemplate(src: string, ctx: VarContext, d: Pick<SalesDocument, 'number' | 'issueDate' | 'validUntil' | 'lines' | 'vatRate'>) {
  const t = docTotals(d);
  const docVals: Record<string, string> = {
    belgeNo: d.number || '(kayıtta verilecek)', belgeTarihi: fmtDate(d.issueDate), gecerlilikTarihi: d.validUntil ? fmtDate(d.validUntil) : '',
    araToplam: fmtMoney(t.subtotal, true), kdvTutari: fmtMoney(t.vat, true), genelToplam: fmtMoney(t.total, true),
  };
  const pre = src.replace(DOC_TOKEN, (_m, k: string) => docVals[k] ?? '');
  const r = renderTemplate(pre, ctx);
  return { text: r.text, missing: r.missing, unknown: r.unknown.filter((u) => u !== 'hizmetTablosu') };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s: string) => esc(s).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');

export function linesTableHtml(d: Pick<SalesDocument, 'lines' | 'vatRate'>): string {
  if (!d.lines.length) return '';
  const t = docTotals(d);
  const rows = d.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.description)}</td><td class="r">${l.quantity}</td><td class="r">${fmtMoney(l.unitPrice, true)}</td><td class="r">${l.discount ? `%${l.discount}` : '—'}</td><td class="r"><b>${fmtMoney(lineNet(l), true)}</b></td></tr>`).join('');
  return `<table class="doc-table"><thead><tr><th>#</th><th>Hizmet</th><th class="r">Miktar</th><th class="r">Birim fiyat</th><th class="r">İndirim</th><th class="r">Tutar</th></tr></thead><tbody>${rows}</tbody>
<tfoot><tr><td colspan="5" class="r">Ara toplam</td><td class="r">${fmtMoney(t.subtotal, true)}</td></tr>
<tr><td colspan="5" class="r">KDV (%${d.vatRate})</td><td class="r">${fmtMoney(t.vat, true)}</td></tr>
<tr class="total"><td colspan="5" class="r">Genel toplam</td><td class="r">${fmtMoney(t.total, true)}</td></tr></tfoot></table>`;
}

/** Belge gövdesini HTML'e çevirir (başlıklar **kalın**, listeler "- ", tablo yer tutucusu). */
export function bodyToHtml(body: string, d: Pick<SalesDocument, 'lines' | 'vatRate'>): string {
  const table = linesTableHtml(d);
  let usedTable = false;
  const html = body.trim().split(/\n{2,}/).map((block) => {
    if (/^\s*\{\{\s*hizmetTablosu\s*\}\}\s*$/.test(block)) { usedTable = true; return table; }
    const lines = block.split('\n');
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`;
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
  // Şablonda tablo yeri belirtilmediyse ve satır varsa sona eklenir
  return usedTable || !table ? html : html + table;
}

export function documentPrintHtml(d: SalesDocument, company: CompanySettings): string {
  return `<div class="doc-page">
  <header class="doc-head">
    <div><div class="doc-company">${esc(company.name)}</div><div class="doc-muted">${esc(company.address)}<br>${esc(company.phone)} · ${esc(company.email)}${company.taxNumber ? `<br>VKN: ${esc(company.taxNumber)}` : ''}</div></div>
    <div class="doc-meta"><div class="doc-kind">${d.kind === 'proposal' ? 'TEKLİF' : 'SÖZLEŞME'}</div><div><b>No:</b> ${esc(d.number)}</div><div><b>Tarih:</b> ${fmtDate(d.issueDate)}</div>${d.validUntil ? `<div><b>${d.kind === 'proposal' ? 'Geçerlilik' : 'Bitiş'}:</b> ${fmtDate(d.validUntil)}</div>` : ''}</div>
  </header>
  <div class="doc-party"><span class="doc-muted">${d.kind === 'proposal' ? 'Sayın' : 'Taraf'}</span><br><b>${esc(d.partyName)}</b></div>
  <h1 class="doc-title">${esc(d.title)}</h1>
  <div class="doc-body">${bodyToHtml(d.body, d)}</div>
</div>`;
}

/** Belge görünümü (ekran önizlemesi, yazdırma ve e-posta için ortak). */
export const DOC_EMAIL_CSS = `
.doc-page{font-family:Inter,Arial,sans-serif;color:#0f172a;font-size:13.5px;line-height:1.6}
.doc-head{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #1d4ed8;padding-bottom:14px;margin-bottom:18px}
.doc-company{font-size:18px;font-weight:700;color:#1d4ed8}
.doc-muted{color:#64748b;font-size:12px;line-height:1.5}
.doc-meta{text-align:right;font-size:12.5px}
.doc-kind{font-size:20px;font-weight:800;letter-spacing:.08em;color:#0f172a;margin-bottom:4px}
.doc-party{margin-bottom:14px}
.doc-title{font-size:17px;margin:0 0 14px}
.doc-body p{margin:0 0 10px}
.doc-body ul,.doc-body ol{margin:0 0 10px;padding-left:20px}
.doc-table{width:100%;border-collapse:collapse;margin:8px 0 16px;font-size:12.5px}
.doc-table th{background:#eff6ff;color:#1e3a8a;text-align:left;padding:7px 8px;border-bottom:1px solid #bfdbfe}
.doc-table td{padding:7px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top}
.doc-table .r{text-align:right;white-space:nowrap}
.doc-table tfoot td{border-bottom:0;padding:4px 8px}
.doc-table tfoot tr.total td{font-weight:800;font-size:14px;border-top:2px solid #0f172a;padding-top:8px}
`;

/** Belgeyi yeni pencerede açar ve yazdırma (PDF olarak kaydet) penceresini başlatır. */
export function printDocument(d: SalesDocument, company: CompanySettings): boolean {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${esc(d.number)} – ${esc(d.title)}</title>
<style>${DOC_EMAIL_CSS}
@page{size:A4;margin:16mm 14mm}
body{margin:0;background:#fff}
.doc-page{max-width:780px;margin:24px auto;padding:0 12px}
@media print{.doc-page{margin:0;padding:0}.noprint{display:none}}
.noprint{position:fixed;top:12px;right:12px;font-family:Arial;padding:10px 16px;background:#1d4ed8;color:#fff;border:0;border-radius:8px;cursor:pointer;font-size:14px}
</style></head><body><button class="noprint" onclick="window.print()">Yazdır / PDF kaydet</button>${documentPrintHtml(d, company)}
<script>setTimeout(function(){window.print()},400)</script></body></html>`);
  w.document.close();
  return true;
}
