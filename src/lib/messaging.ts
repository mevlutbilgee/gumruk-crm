// ---------------------------------------------------------------------------
// E-posta şablonları, değişkenler ({{firmaAdi}} …) ve otomatik bildirim kuralları.
// Toplu gönderimde her alıcıya kendi bilgileriyle doldurulmuş AYRI bir e-posta gider.
// ---------------------------------------------------------------------------
import type {
  AutomationKind, CompanySettings, Customer, Database, EmailAutomation, EmailTemplate, Invoice, Lead, MessageAudience, Payment,
} from '@/data/types';
import { CUSTOMER_STATUS } from './constants';
import { buildAccounts } from './finance';
import { diffDays, fmtDate, fmtMoney, today, trLower } from './utils';

// ---------------- Değişkenler ----------------
export interface MessageVar {
  key: string;
  label: string;
  /** Örnek değer (önizlemede ve yardımda) */
  example: string;
  /** Hangi kitlede dolu gelir */
  scope: 'all' | 'customers' | 'leads' | 'company';
  /** Aynı değişkenin kabul edilen diğer yazımları (örn. customerName) */
  aliases?: string[];
}

export const MESSAGE_VARS: MessageVar[] = [
  { key: 'firmaAdi', label: 'Firma adı', example: 'Anadolu Tekstil A.Ş.', scope: 'all', aliases: ['customerName', 'companyName', 'firma', 'musteriAdi'] },
  { key: 'yetkili', label: 'Yetkili / ilgili kişi', example: 'Ahmet Yıldız', scope: 'all', aliases: ['contactName', 'ilgiliKisi', 'adSoyad'] },
  { key: 'unvan', label: 'Yetkilinin ünvanı', example: 'Dış Ticaret Müdürü', scope: 'all', aliases: ['contactTitle'] },
  { key: 'eposta', label: 'E-posta', example: 'ahmet@anadolutekstil.com', scope: 'all', aliases: ['email'] },
  { key: 'telefon', label: 'Telefon', example: '0212 555 10 20', scope: 'all', aliases: ['phone'] },
  { key: 'il', label: 'İl', example: 'İstanbul', scope: 'all', aliases: ['city', 'sehir'] },
  { key: 'ilce', label: 'İlçe', example: 'Tuzla', scope: 'all', aliases: ['district'] },
  { key: 'sektor', label: 'Sektör', example: 'Tekstil', scope: 'all', aliases: ['sector'] },
  { key: 'temsilci', label: 'Müşteri temsilcisi', example: 'Murat Kahraman', scope: 'all', aliases: ['owner', 'temsilciAdi'] },
  { key: 'hizmetler', label: 'Aldığı / ilgilendiği hizmetler', example: 'DİİB, YYS', scope: 'all', aliases: ['services', 'paketler'] },
  { key: 'musteriId', label: 'Müşteri ID (aday kodu)', example: 'PM-0101', scope: 'leads', aliases: ['leadCode'] },
  { key: 'vergiNo', label: 'Vergi no', example: '1234567890', scope: 'customers', aliases: ['taxNumber'] },
  { key: 'durum', label: 'Durum', example: 'Aktif', scope: 'all', aliases: ['status'] },
  { key: 'cariBakiye', label: 'Cari bakiye', example: '₺21.000,00', scope: 'customers', aliases: ['balance', 'bakiye'] },
  { key: 'gecikenTutar', label: 'Geciken ödeme toplamı', example: '₺9.500,00', scope: 'customers', aliases: ['overdueAmount'] },
  { key: 'sonrakiOdemeTarihi', label: 'Sonraki ödeme tarihi', example: '15 Oca 2027', scope: 'customers', aliases: ['nextPaymentDate'] },
  { key: 'sonrakiOdemeTutari', label: 'Sonraki ödeme tutarı', example: '₺9.500', scope: 'customers', aliases: ['nextPaymentAmount'] },
  { key: 'bugun', label: 'Bugünün tarihi', example: '09 Ara 2026', scope: 'company', aliases: ['today', 'tarih'] },
  { key: 'sirketAdi', label: 'Bizim şirket adı', example: 'Örnek Gümrük Müşavirliği', scope: 'company', aliases: ['companyNameOurs', 'gonderen'] },
  { key: 'sirketTelefon', label: 'Bizim telefon', example: '0212 000 00 00', scope: 'company' },
  { key: 'sirketEposta', label: 'Bizim e-posta', example: 'info@ornekgumruk.com', scope: 'company' },
];

/** Otomatik bildirimlere özel değişkenler */
export const AUTOMATION_VARS: Record<AutomationKind, MessageVar[]> = {
  payment_upcoming: [
    { key: 'odemeTutari', label: 'Ödeme tutarı', example: '₺9.500', scope: 'customers' },
    { key: 'vadeTarihi', label: 'Vade tarihi', example: '15 Oca 2027', scope: 'customers' },
    { key: 'kalanGun', label: 'Vadeye kalan gün', example: '3', scope: 'customers' },
    { key: 'donem', label: 'Dönem', example: 'Ocak 2027', scope: 'customers' },
    { key: 'hizmet', label: 'Hizmet', example: 'DİİB', scope: 'customers' },
  ],
  payment_overdue: [
    { key: 'odemeTutari', label: 'Ödeme tutarı', example: '₺9.500', scope: 'customers' },
    { key: 'vadeTarihi', label: 'Vade tarihi', example: '15 Kas 2026', scope: 'customers' },
    { key: 'gecikmeGun', label: 'Gecikme (gün)', example: '7', scope: 'customers' },
    { key: 'donem', label: 'Dönem', example: 'Kasım 2026', scope: 'customers' },
    { key: 'hizmet', label: 'Hizmet', example: 'DİİB', scope: 'customers' },
  ],
  invoice_created: [
    { key: 'faturaNo', label: 'Fatura no', example: 'MCN2026000000123', scope: 'customers' },
    { key: 'faturaTarihi', label: 'Fatura tarihi', example: '09 Ara 2026', scope: 'customers' },
    { key: 'faturaTutari', label: 'Fatura tutarı', example: '₺11.000,00', scope: 'customers' },
  ],
  monthly_statement: [],
  welcome_customer: [],
};

const norm = (s: string) => trLower(s).replace(/[^a-z0-9çğıöşü]/g, '');
const KEY_INDEX = (() => {
  const m = new Map<string, string>();
  const all = [...MESSAGE_VARS, ...Object.values(AUTOMATION_VARS).flat()];
  for (const v of all) { m.set(norm(v.key), v.key); v.aliases?.forEach((a) => m.set(norm(a), v.key)); }
  return m;
})();
export const canonicalVar = (name: string) => KEY_INDEX.get(norm(name));

export type VarContext = Record<string, string>;

/** Bir müşteri / aday için değişken değerleri. `extra` otomatik bildirime özel değerler içindir. */
export interface ContextHelpers {
  company: CompanySettings;
  userName: (id: string) => string;
  packageName: (id: string) => string;
  balances?: Map<string, number>;
  payments?: Payment[];
}

export function makeHelpers(db: Database, withFinance = true): ContextHelpers {
  const users = new Map(db.users.map((u) => [u.id, u.name]));
  const pk = new Map(db.packages.map((p) => [p.id, p.name]));
  const balances = new Map<string, number>();
  if (withFinance) for (const a of buildAccounts(db.customers, db.invoices, db.receipts)) if (a.customerId) balances.set(a.customerId, a.balance);
  return { company: db.company, userName: (id) => users.get(id) ?? '', packageName: (id) => pk.get(id) ?? '', balances, payments: db.payments };
}

function companyVars(h: ContextHelpers): VarContext {
  return { bugun: fmtDate(today()), sirketAdi: h.company.name, sirketTelefon: h.company.phone, sirketEposta: h.company.email };
}

export function customerContext(c: Customer, h: ContextHelpers, extra: VarContext = {}): VarContext {
  const T = today();
  const pays = (h.payments ?? []).filter((p) => p.customerId === c.id && p.status === 'pending');
  const overdue = pays.filter((p) => p.dueDate < T).reduce((a, p) => a + p.amount, 0);
  const next = pays.filter((p) => p.dueDate >= T).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const bal = h.balances?.get(c.id);
  return {
    ...companyVars(h),
    firmaAdi: c.companyName, yetkili: c.contactName, unvan: c.contactTitle ?? '', eposta: c.email, telefon: c.phone,
    il: c.city, ilce: c.district ?? '', sektor: c.sector, temsilci: h.userName(c.ownerId), vergiNo: c.taxNumber,
    hizmetler: c.subscriptions.filter((s) => s.active).map((s) => h.packageName(s.packageId)).filter(Boolean).join(', '),
    durum: CUSTOMER_STATUS[c.status]?.label ?? '', musteriId: '',
    cariBakiye: bal === undefined ? fmtMoney(0, true) : fmtMoney(bal, true),
    gecikenTutar: fmtMoney(overdue, true),
    sonrakiOdemeTarihi: next ? fmtDate(next.dueDate) : '', sonrakiOdemeTutari: next ? fmtMoney(next.amount) : '',
    ...extra,
  };
}

export function leadContext(l: Lead, h: ContextHelpers): VarContext {
  return {
    ...companyVars(h),
    firmaAdi: l.companyName, yetkili: l.contactName, unvan: l.contactTitle ?? '', eposta: l.email, telefon: l.phone,
    il: l.city, ilce: l.district ?? '', sektor: l.sector, temsilci: h.userName(l.ownerId), musteriId: l.leadCode ?? '',
    hizmetler: l.interests.map((i) => h.packageName(i.packageId)).filter(Boolean).join(', '),
    durum: l.followStatus ?? '', vergiNo: '', cariBakiye: '', gecikenTutar: '', sonrakiOdemeTarihi: '', sonrakiOdemeTutari: '',
  };
}

export function sampleContext(company: CompanySettings, kind?: AutomationKind): VarContext {
  const ctx: VarContext = {};
  for (const v of [...MESSAGE_VARS, ...(kind ? AUTOMATION_VARS[kind] : [])]) ctx[v.key] = v.example;
  return { ...ctx, ...companyVars({ company, userName: () => '', packageName: () => '' }) };
}

// ---------------- Şablon işleme ----------------
const TOKEN = /\{\{\s*([^{}|]+?)\s*(?:\|\s*([^{}]*?)\s*)?\}\}/g;

export interface RenderResult { text: string; missing: string[]; unknown: string[] }

/** {{firmaAdi}} → değeri. {{yetkili|Yetkili}} boşsa "Yetkili" yazar. */
export function renderTemplate(src: string, ctx: VarContext): RenderResult {
  const missing = new Set<string>(); const unknown = new Set<string>();
  const text = src.replace(TOKEN, (_m, name: string, fallback?: string) => {
    const key = canonicalVar(name);
    if (!key || !(key in ctx)) { unknown.add(name.trim()); return `{{${name.trim()}}}`; }
    const v = (ctx[key] ?? '').trim();
    if (!v) { if (fallback === undefined) missing.add(key); return fallback ?? ''; }
    return v;
  });
  return { text, missing: [...missing], unknown: [...unknown] };
}

/** Metinde kullanılan değişkenler */
export function usedVars(...srcs: string[]): string[] {
  const out = new Set<string>();
  for (const s of srcs) for (const m of s.matchAll(TOKEN)) out.add(canonicalVar(m[1]) ?? m[1].trim());
  return [...out];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const linkify = (s: string) => s
  .replace(/\b(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" style="color:#1d4ed8">$1</a>')
  .replace(/\b([\w.+-]+@[\w-]+\.[\w.-]+[a-z])\b/gi, '<a href="mailto:$1" style="color:#1d4ed8">$1</a>')
  .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');

/** Düz metni markalı, e-posta istemcileriyle uyumlu HTML'e çevirir. */
export function toEmailHtml(text: string, company: CompanySettings): string {
  const paras = text.trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px;line-height:1.6">${linkify(esc(p)).replace(/\n/g, '<br>')}</p>`).join('');
  const contact = [company.phone, company.email].filter(Boolean).map(esc).join(' · ');
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;padding:24px 12px">
<div style="font-family:Inter,Arial,sans-serif;max-width:640px;margin:auto;color:#0f172a;font-size:14.5px">
  <div style="background:#1d4ed8;color:#fff;padding:16px 24px;border-radius:12px 12px 0 0;font-weight:700;font-size:16px">${esc(company.name)}</div>
  <div style="background:#fff;border:1px solid #e2e8f0;border-top:0;padding:24px;border-radius:0 0 12px 12px">${paras}</div>
  <div style="font-size:11.5px;color:#94a3b8;text-align:center;margin-top:14px;line-height:1.5">
    ${esc(company.name)}${contact ? ` · ${contact}` : ''}${company.address ? `<br>${esc(company.address)}` : ''}<br>
    Bu e-posta bilgilendirme amacıyla gönderilmiştir. Almak istemiyorsanız bu e-postayı yanıtlamanız yeterlidir.
  </div>
</div></body></html>`;
}

// ---------------- Alıcılar ----------------
export interface Recipient {
  entityType: 'customer' | 'lead';
  id: string;
  name: string;
  contact: string;
  email: string;
  optOut: boolean;
  ctx: VarContext;
}
export const validEmail = (e?: string) => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

export function recipientsFor(db: Database, audience: MessageAudience, h = makeHelpers(db, audience === 'customers')): Recipient[] {
  return audience === 'customers'
    ? db.customers.map((c) => ({ entityType: 'customer' as const, id: c.id, name: c.companyName, contact: c.contactName, email: c.email?.trim() ?? '', optOut: !!c.emailOptOut, ctx: customerContext(c, h) }))
    : db.leads.filter((l) => l.stage !== 'won').map((l) => ({ entityType: 'lead' as const, id: l.id, name: l.companyName, contact: l.contactName, email: l.email?.trim() ?? '', optOut: !!l.emailOptOut, ctx: leadContext(l, h) }));
}

// ---------------- Hazır şablonlar ----------------
export const DEFAULT_TEMPLATES: Omit<EmailTemplate, 'createdAt' | 'updatedAt'>[] = [
  { id: 'tpl_genel', name: 'Genel bilgilendirme', subject: '{{firmaAdi}} için bilgilendirme',
    body: 'Sayın {{yetkili|Yetkili}},\n\n{{firmaAdi}} adına sizi bilgilendirmek isteriz: …\n\nSorularınız için bize {{sirketTelefon}} numarasından veya bu e-postayı yanıtlayarak ulaşabilirsiniz.\n\nSaygılarımızla,\n{{temsilci}}\n{{sirketAdi}}' },
  { id: 'tpl_mevzuat', name: 'Mevzuat değişikliği duyurusu', subject: 'Önemli mevzuat değişikliği hakkında',
    body: 'Sayın {{yetkili|Yetkili}},\n\nGümrük ve dış ticaret mevzuatında {{firmaAdi}} firmanızı ilgilendirebilecek bir değişiklik yayımlanmıştır.\n\n**Değişikliğin özeti:** …\n**Yürürlük tarihi:** …\n\nFirmanız özelinde etkisini birlikte değerlendirmek için {{temsilci}} ile iletişime geçebilirsiniz.\n\nSaygılarımızla,\n{{sirketAdi}}' },
  { id: 'tpl_bakiye', name: 'Cari bakiye hatırlatma', subject: '{{firmaAdi}} cari hesap bakiyesi ({{bugun}})',
    body: 'Sayın {{yetkili|Yetkili}},\n\n{{bugun}} itibarıyla {{firmaAdi}} cari hesap bakiyeniz **{{cariBakiye}}**’dir.\n\nÖdemenizi yaptıysanız bu e-postayı dikkate almayınız. Ekstre talebi için bu e-postayı yanıtlamanız yeterlidir.\n\nSaygılarımızla,\n{{sirketAdi}}' },
  { id: 'tpl_aday', name: 'Aday tanışma / hizmet tanıtımı', subject: '{{hizmetler|Hizmetlerimiz}} hakkında',
    body: 'Sayın {{yetkili|Yetkili}},\n\nGeçtiğimiz günlerde yaptığımız görüşme için teşekkür ederiz. {{firmaAdi}} için {{hizmetler|gümrük ve dış ticaret}} konularında sunabileceğimiz desteği kısaca paylaşmak isteriz: …\n\nUygun olduğunuz bir zamanda kısa bir görüşme planlayabiliriz.\n\nSaygılarımızla,\n{{temsilci}}\n{{sirketAdi}} · {{sirketTelefon}}' },
];

// ---------------- Otomatik bildirimler ----------------
export const AUTOMATION_META: Record<AutomationKind, { title: string; description: string; daysLabel?: string; daysMin?: number; daysMax?: number }> = {
  payment_upcoming: { title: 'Ödeme hatırlatma', description: 'Ödeme planındaki her ödeme için, vadeden belirlenen gün kadar önce müşteriye hatırlatma gönderilir.', daysLabel: 'Vadeden kaç gün önce', daysMin: 0, daysMax: 30 },
  payment_overdue: { title: 'Gecikmiş ödeme bildirimi', description: 'Vadesi geçen ve ödenmeyen her ödeme için, belirlenen gün kadar gecikince müşteriye bir kez bildirim gönderilir.', daysLabel: 'Kaç gün gecikince', daysMin: 1, daysMax: 60 },
  invoice_created: { title: 'Yeni fatura bildirimi', description: 'Sisteme yeni bir fatura girildiğinde (elle, toplu ekleme veya içe aktarma) bağlı olduğu müşteriye bilgi verilir.' },
  monthly_statement: { title: 'Aylık cari bakiye bildirimi', description: 'Her ay belirlenen günde, cari bakiyesi (borcu) olan müşterilere güncel bakiyeleri gönderilir.', daysLabel: 'Ayın kaçında', daysMin: 1, daysMax: 28 },
  welcome_customer: { title: 'Hoş geldiniz e-postası', description: 'Yeni müşteri kaydı açıldığında (veya aday müşteriye dönüştürüldüğünde) karşılama e-postası gönderilir.' },
};

export const DEFAULT_AUTOMATIONS: EmailAutomation[] = [
  { id: 'payment_upcoming', enabled: false, days: 3, sent: [], subject: 'Ödeme hatırlatması: {{donem}} · {{odemeTutari}}',
    body: 'Sayın {{yetkili|Yetkili}},\n\n{{firmaAdi}} için {{hizmet}} hizmetine ait {{donem}} dönemi ödemesinin vadesi **{{vadeTarihi}}** ({{kalanGun}} gün sonra), tutarı **{{odemeTutari}}**’dir.\n\nÖdemenizi yaptıysanız bu e-postayı dikkate almayınız.\n\nSaygılarımızla,\n{{sirketAdi}}' },
  { id: 'payment_overdue', enabled: false, days: 7, sent: [], subject: 'Vadesi geçen ödeme: {{donem}} · {{odemeTutari}}',
    body: 'Sayın {{yetkili|Yetkili}},\n\n{{firmaAdi}} için {{hizmet}} hizmetine ait {{donem}} dönemi ödemesinin vadesi {{vadeTarihi}} tarihinde dolmuştur ({{gecikmeGun}} gün). Tutar: **{{odemeTutari}}**.\n\nÖdemenizi en kısa sürede yapmanızı rica ederiz. Ödeme yaptıysanız lütfen dekontu bu e-postaya yanıt olarak iletiniz.\n\nSaygılarımızla,\n{{sirketAdi}}' },
  { id: 'invoice_created', enabled: false, days: 0, sent: [], subject: 'Faturanız düzenlendi: {{faturaNo}}',
    body: 'Sayın {{yetkili|Yetkili}},\n\n{{firmaAdi}} adına {{faturaTarihi}} tarihli **{{faturaNo}}** numaralı **{{faturaTutari}}** tutarındaki faturanız düzenlenmiştir.\n\nGüncel cari bakiyeniz: {{cariBakiye}}\n\nSaygılarımızla,\n{{sirketAdi}}' },
  { id: 'monthly_statement', enabled: false, days: 1, sent: [], subject: '{{firmaAdi}} cari hesap bakiyesi · {{bugun}}',
    body: 'Sayın {{yetkili|Yetkili}},\n\n{{bugun}} itibarıyla {{firmaAdi}} cari hesap bakiyeniz **{{cariBakiye}}**’dir.\n\nDetaylı ekstre için bu e-postayı yanıtlamanız yeterlidir.\n\nSaygılarımızla,\n{{sirketAdi}}' },
  { id: 'welcome_customer', enabled: false, days: 0, sent: [], subject: '{{sirketAdi}} ailesine hoş geldiniz',
    body: 'Sayın {{yetkili|Yetkili}},\n\n{{firmaAdi}} olarak bizi tercih ettiğiniz için teşekkür ederiz. Müşteri temsilciniz {{temsilci}} olacak; {{hizmetler}} süreçlerinizle ilgili tüm sorularınızda size yardımcı olacaktır.\n\nBize {{sirketTelefon}} numarasından veya {{sirketEposta}} adresinden ulaşabilirsiniz.\n\nSaygılarımızla,\n{{sirketAdi}}' },
];

export interface AutomationJob { key: string; customer: Customer; extra: VarContext; reason: string }

/** Bir kuralın bugün göndermesi gereken (henüz gönderilmemiş) e-postaları. */
export function automationJobs(db: Database, a: EmailAutomation, T = today()): AutomationJob[] {
  const sent = new Set(a.sent);
  const cust = new Map(db.customers.map((c) => [c.id, c]));
  const pkg = new Map(db.packages.map((p) => [p.id, p.name]));
  const jobs: AutomationJob[] = [];
  const push = (key: string, c: Customer | undefined, extra: VarContext, reason: string) => {
    if (!c || sent.has(key) || c.status === 'passive') return;
    jobs.push({ key, customer: c, extra, reason });
  };
  const payExtra = (p: Payment): VarContext => ({ odemeTutari: fmtMoney(p.amount), vadeTarihi: fmtDate(p.dueDate), donem: p.periodLabel, hizmet: pkg.get(p.packageId) ?? '' });

  switch (a.id) {
    case 'payment_upcoming':
      for (const p of db.payments) {
        if (p.status !== 'pending') continue;
        const left = diffDays(p.dueDate, T);
        if (left < 0 || left > a.days) continue;
        push(`pay:${p.id}`, cust.get(p.customerId), { ...payExtra(p), kalanGun: String(left) }, `${fmtDate(p.dueDate)} vadeli ${fmtMoney(p.amount)} · ${left} gün kaldı`);
      }
      break;
    case 'payment_overdue':
      for (const p of db.payments) {
        if (p.status !== 'pending') continue;
        const late = diffDays(T, p.dueDate);
        // Çok eski gecikmeler için toplu e-posta yağmuru olmasın: en fazla 30 gün geriye bakılır
        if (late < a.days || late > a.days + 30) continue;
        push(`late:${p.id}`, cust.get(p.customerId), { ...payExtra(p), gecikmeGun: String(late) }, `${fmtDate(p.dueDate)} vadeli ${fmtMoney(p.amount)} · ${late} gün gecikme`);
      }
      break;
    case 'invoice_created':
      for (const i of db.invoices as Invoice[]) {
        // Yalnızca kural etkinleştirildikten sonra sisteme girilen faturalar
        if (!a.enabledAt || i.kind !== 'invoice' || !i.customerId || i.createdAt < a.enabledAt) continue;
        push(`inv:${i.id}`, cust.get(i.customerId), { faturaNo: i.invoiceNo, faturaTarihi: fmtDate(i.invoiceDate), faturaTutari: fmtMoney(i.amount, true) }, `${i.invoiceNo} · ${fmtMoney(i.amount, true)}`);
      }
      break;
    case 'monthly_statement': {
      if (Number(T.slice(8, 10)) < a.days) break;
      const month = T.slice(0, 7);
      for (const acc of buildAccounts(db.customers, db.invoices, db.receipts)) {
        if (!acc.customerId || acc.balance <= 0.5) continue;
        push(`stmt:${acc.customerId}:${month}`, cust.get(acc.customerId), {}, `Bakiye ${fmtMoney(acc.balance, true)}`);
      }
      break;
    }
    case 'welcome_customer':
      for (const c of db.customers) {
        if (!a.enabledAt || c.createdAt < a.enabledAt) continue;
        push(`welcome:${c.id}`, c, {}, `Kayıt: ${fmtDate(c.createdAt)}`);
      }
      break;
  }
  return jobs;
}

/** Gönderilmiş anahtar listesi büyümesin: eski kayıtları kırp */
export const trimSent = (keys: string[]) => keys.slice(-3000);

export const automationWindowHint = (a: EmailAutomation) =>
  a.id === 'payment_upcoming' ? `Vadesine 0–${a.days} gün kalan ödemeler`
    : a.id === 'payment_overdue' ? `${a.days}–${a.days + 30} gün gecikmiş ödemeler`
      : a.id === 'monthly_statement' ? `Her ayın ${a.days}. günü (o ay gönderilmediyse)`
        : `Etkinleştirildikten sonra eklenen kayıtlar${a.enabledAt ? ` (${fmtDate(a.enabledAt)} itibarıyla)` : ''}`;

