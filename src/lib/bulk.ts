// ---------------------------------------------------------------------------
// Toplu ekleme & içe aktarma çekirdeği: sütun tanımları, CSV/Excel okuma,
// başlık eşleştirme, satır doğrulama ve şablon üretimi.
// Excel (ExcelJS) yalnızca ihtiyaç anında yüklenir; ana paketi büyütmez.
// ---------------------------------------------------------------------------
import type { Cell, CellValue, Workbook } from 'exceljs';
import {
  CERTIFICATES, CERT_MAP, CITIES, CUSTOMER_STATUS, CYCLE_LABELS, INVOICE_SCENARIOS, LEAD_FOLLOW_STATUSES, LEAD_PLANNING, LEAD_QUESTIONS,
  LEAD_SOURCES, LEAD_STAGES, SECTORS,
} from './constants';
import { colorFor, listPriceFor, today, toISODate, uid } from './utils';
import { type CustomerIndex, companyKey, matchCustomer, normalizeBankAccount, round2 } from './finance';
import type {
  BillingCycle, Customer, CustomerStatus, DiscountType, Invoice, Lead, LeadQuestionKey, LeadSource, Receipt, ServicePackage, User,
} from '@/data/types';

export type Entity = 'customers' | 'leads' | 'packages' | 'invoices' | 'receipts';
export type RawRow = Record<string, string>;
export type Issue = { level: 'error' | 'warning'; msg: string };

export interface ColumnDef {
  key: string;
  header: string;
  required?: boolean;
  /** Başlık eşleştirmede kabul edilen alternatif adlar */
  aliases?: string[];
  hint: string;
  example: string;
  width: number;
  /** Açılır liste seçenekleri (şablon ve hücre önerileri için) */
  options?: (ctx: BulkContext) => string[];
  /** Virgülle ayrılmış çoklu değer */
  multi?: boolean;
  date?: boolean;
  /** Excel'de metin olarak saklanmalı (baştaki sıfırlar korunur) */
  text?: boolean;
  /** Açılır liste yalnızca öneri; listede olmayan değer de yazılabilir */
  freeText?: boolean;
  /** Tutar sütunu (Excel'de #.##0,00 biçimi) */
  money?: boolean;
}

export interface BulkContext {
  packages: ServicePackage[];
  users: User[];
  currentUserId: string;
  existingNames: Set<string>;
  existingTaxNumbers: Set<string>;
  /** Fatura/tahsilat: müşteri eşleştirme dizini */
  customerIndex?: CustomerIndex;
  customerNames?: string[];
  customerLabel?: Map<string, string>;
  existingLeadCodes?: Set<string>;
  existingInvoiceNos?: Set<string>;
  existingReceiptKeys?: Set<string>;
  accountOptions?: string[];
}

/** Tahsilat mükerrer kontrolü anahtarı: cari + tarih + tutar */
export const receiptKey = (r: Pick<Receipt, 'customerId' | 'payerName' | 'date' | 'amount'>) =>
  `${r.customerId ?? companyKey(r.payerName)}|${r.date}|${round2(r.amount)}`;

// ---------------- Normalleştirme yardımcıları ----------------
const TR_MAP: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
/** Karşılaştırma anahtarı: küçük harf, Türkçe karakterler sadeleşmiş, yalnızca harf/rakam. */
export const norm = (s: string) =>
  s.toLocaleLowerCase('tr-TR').replace(/[çğıiöşüâîû]/g, (c) => TR_MAP[c] ?? c).replace(/[^a-z0-9]/g, '');

const splitList = (s: string) => s.split(/[,;|/+\n]+/).map((x) => x.trim()).filter(Boolean);
const pad = (n: number) => String(n).padStart(2, '0');
export const fmtTrDate = (iso: string) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');

/** "15.03.2025", "15/03/25", "2025-03-15", Excel seri numarası (45731) → ISO tarih */
export function parseFlexibleDate(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let mt: RegExpMatchArray | null;
  if ((mt = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[ T].*)?$/))) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
  else if ((mt = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{2}|\d{4})(?:\s.*)?$/))) {
    d = +mt[1]; m = +mt[2]; y = +mt[3]; if (y < 100) y += 2000;
  } else if (/^\d{5}(\.\d+)?$/.test(s)) {
    // Excel seri tarihi (1900 tarih sistemi)
    const ms = Math.round((+s - 25569) * 86400000);
    const dt = new Date(ms);
    y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate();
  } else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 1950 || y > 2100) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** "1.500,50", "1500.5", "%10", "₺ 2.000" → sayı */
export function parseFlexibleNumber(input: string): number | null {
  let s = input.replace(/[%₺\s]|TL|tl/g, '').trim();
  if (!s) return null;
  const lastComma = s.lastIndexOf(','); const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ''); // 1.500 → 1500 (binlik ayırıcı)
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function matchOption<T extends string>(input: string, options: { value: T; labels: string[] }[]): T | null {
  const n = norm(input);
  if (!n) return null;
  for (const o of options) if (o.labels.some((l) => norm(l) === n)) return o.value;
  return null;
}

const CITY_INDEX = new Map(CITIES.map((c) => [norm(c), c]));
const SECTOR_INDEX = new Map(SECTORS.map((c) => [norm(c), c]));
/** Sertifika listesi düzenlenebildiği için dizin her kullanımda güncel listeden kurulur */
const certIndex = () => {
  const m = new Map<string, string>();
  CERTIFICATES.forEach((c) => [c.code, c.name, c.short].forEach((l) => m.set(norm(l), c.code)));
  if (CERT_MAP.YYS) { m.set(norm('AEO'), 'YYS'); m.set(norm('Yetkilendirilmiş Yükümlü'), 'YYS'); }
  return m;
};

const CYCLE_OPTS: { value: BillingCycle; labels: string[] }[] = [
  { value: 'monthly', labels: ['Aylık', 'Ay', 'monthly', 'A', 'M'] },
  { value: 'yearly', labels: ['Yıllık', 'Yıl', 'yearly', 'annual', 'Y'] },
];
const DISCOUNT_OPTS: { value: DiscountType; labels: string[] }[] = [
  { value: 'percent', labels: ['Yüzde', '%', 'percent', 'oran'] },
  { value: 'amount', labels: ['Tutar', '₺', 'TL', 'amount', 'TRY'] },
];
const STATUS_OPTS = (Object.entries(CUSTOMER_STATUS) as [CustomerStatus, { label: string }][]).map(([value, v]) => ({ value, labels: [v.label, value] }));
const YESNO_OPTS: { value: 'y' | 'n'; labels: string[] }[] = [
  { value: 'y', labels: ['Evet', 'E', 'Var', 'Yes', 'Y', '1', 'true', 'Yapıyor', 'Mevcut', 'X', '✓'] },
  { value: 'n', labels: ['Hayır', 'Hayir', 'H', 'Yok', 'No', 'N', '0', 'false', 'Yapmıyor'] },
];
const SOURCE_OPTS = (Object.entries(LEAD_SOURCES) as [LeadSource, string][]).map(([value, label]) => ({ value, labels: [label, value] }));

// ---------------- Sütun tanımları ----------------
const common = {
  companyName: { key: 'companyName', header: 'Firma Adı', required: true, aliases: ['Firma', 'Şirket', 'Şirket Adı', 'Unvan', 'Firma Ünvanı', 'Company'], hint: 'Firmanın tam ticari unvanı.', example: 'Anadolu Tekstil A.Ş.', width: 220 },
  contactName: { key: 'contactName', header: 'Yetkili Adı Soyadı', required: true, aliases: ['Yetkili', 'Yetkili Kişi', 'İlgili Kişi', 'Ad Soyad', 'Contact'], hint: 'Birincil iletişim kişisi.', example: 'Ahmet Yıldız', width: 160 },
  contactTitle: { key: 'contactTitle', header: 'Yetkili Ünvanı', aliases: ['Ünvan', 'Görev', 'Pozisyon'], hint: 'Örn. Dış Ticaret Müdürü.', example: 'Dış Ticaret Müdürü', width: 150 },
  email: { key: 'email', header: 'E-posta', aliases: ['Eposta', 'Mail', 'E-mail', 'Email'], hint: 'Geçerli bir e-posta adresi.', example: 'ahmet@anadolutekstil.com.tr', width: 200 },
  phone: { key: 'phone', header: 'Telefon', aliases: ['Tel', 'Telefon No', 'GSM', 'Cep'], hint: 'Serbest biçim.', example: '0212 555 10 20', width: 140, text: true },
  city: { key: 'city', header: 'Şehir', required: true, aliases: ['İl', 'Sehir', 'City'], hint: "Türkiye'nin 81 ilinden biri.", example: 'İstanbul', width: 120, options: () => CITIES },
  sector: { key: 'sector', header: 'Sektör', aliases: ['Sektor', 'Faaliyet Alanı'], hint: 'Listeden seçin; farklı bir değer olduğu gibi kaydedilir.', example: 'Tekstil', width: 150, options: () => SECTORS, freeText: true },
  packages: { key: 'packages', header: 'Paket Kodları', aliases: ['Paketler', 'Paket', 'Hizmetler', 'İş Kalemleri', 'Hizmet Paketleri'], hint: 'Virgülle ayrılmış hizmet kodları veya adları. Örn. GMUS, DIIB', example: 'GMUS, DIIB', width: 130, multi: true, options: (c: BulkContext) => c.packages.filter((p) => p.active).map((p) => p.code) },
  cycle: { key: 'cycle', header: 'Periyot', aliases: ['Ödeme Periyodu', 'Aylık/Yıllık', 'Faturalama'], hint: 'Aylık veya Yıllık. Boşsa Aylık. Tüm paketlere uygulanır.', example: 'Aylık', width: 95, options: () => Object.values(CYCLE_LABELS) },
  discountType: { key: 'discountType', header: 'İndirim Tipi', aliases: ['İndirim Türü'], hint: 'Yüzde veya Tutar. Boşsa Yüzde.', example: 'Yüzde', width: 105, options: () => ['Yüzde', 'Tutar'] },
  discountValue: { key: 'discountValue', header: 'İndirim', aliases: ['İndirim Değeri', 'İndirim Oranı', 'İskonto'], hint: 'Yüzde için 0-100, tutar için ₺ (her paket için).', example: '10', width: 85 },
  certificates: { key: 'certificates', header: 'Sertifikalar', aliases: ['Sertifika', 'Belgeler', 'Statüler'], hint: 'Virgülle ayrılmış sertifika kodları. Örn. YYS, DIIB. VKN girilirse listelerden otomatik tamamlanır.', example: 'YYS, DIIB', width: 150, multi: true, options: () => CERTIFICATES.map((c) => c.code) },
  owner: { key: 'owner', header: 'Temsilci', aliases: ['Sorumlu', 'Satış Temsilcisi', 'Temsilci E-posta'], hint: 'Kullanıcının e-postası veya adı. Boşsa siz atanırsınız.', example: 'elif@ornekgumruk.com', width: 180, options: (c: BulkContext) => c.users.filter((u) => u.active).map((u) => u.email) },
  tags: { key: 'tags', header: 'Etiketler', aliases: ['Etiket'], hint: 'Virgülle ayırın.', example: 'VIP', width: 120 },
  notes: { key: 'notes', header: 'Notlar', aliases: ['Not', 'Açıklama'], hint: 'Serbest metin.', example: 'Aylık hacim yüksek.', width: 200 },
} satisfies Record<string, ColumnDef>;

export const CUSTOMER_COLUMNS: ColumnDef[] = [
  common.companyName, common.contactName, common.contactTitle, common.email, common.phone, common.city,
  { key: 'district', header: 'İlçe / Bölge', aliases: ['İlçe', 'Bölge'], hint: 'İsteğe bağlı.', example: 'Kağıthane', width: 120 },
  { key: 'address', header: 'Adres', aliases: ['Açık Adres'], hint: 'İsteğe bağlı.', example: 'Atatürk Cad. No:12', width: 200 },
  common.sector,
  { key: 'taxNumber', header: 'Vergi No / TCKN', aliases: ['Vergi No', 'VKN', 'TCKN', 'Vergi Numarası'], hint: '10 haneli VKN veya 11 haneli TCKN.', example: '1234567890', width: 130, text: true },
  { key: 'taxOffice', header: 'Vergi Dairesi', aliases: ['VD'], hint: 'İsteğe bağlı.', example: 'Kozyatağı', width: 130 },
  { key: 'website', header: 'Web Sitesi', aliases: ['Web', 'Site', 'Website'], hint: 'İsteğe bağlı.', example: 'www.anadolutekstil.com.tr', width: 180 },
  { ...common.packages, required: true },
  common.cycle, common.discountType, common.discountValue,
  { key: 'startDate', header: 'Başlangıç Tarihi', aliases: ['Başlangıç', 'Sözleşme Tarihi', 'Tarih'], hint: 'GG.AA.YYYY. Boşsa bugün.', example: '01.03.2026', width: 125, date: true },
  { key: 'status', header: 'Durum', aliases: ['Müşteri Durumu'], hint: 'Aktif, Askıda veya Pasif. Boşsa Aktif.', example: 'Aktif', width: 90, options: () => Object.values(CUSTOMER_STATUS).map((s) => s.label) },
  common.certificates, common.owner, common.tags, common.notes,
];

/** Potansiyel müşteri sütunları: firmanın kullandığı “Potansiyel Müşteriler” Excel düzeniyle birebir aynı sırada. */
export const LEAD_COLUMNS: ColumnDef[] = [
  { key: 'leadCode', header: 'Müşteri ID', aliases: ['ID', 'Aday ID', 'Kayıt No', 'Müşteri No'], hint: 'İsteğe bağlı. Kendi numaranız; aynı ID tekrar yüklenirse mükerrer sayılır.', example: 'PM-0101', width: 105, text: true },
  { ...common.companyName, aliases: ['Firma', 'Şirket', 'Şirket Adı', 'Firma Ünvanı', 'Company'] },
  { key: 'city', header: 'İl', aliases: ['Şehir', 'Sehir', 'City'], hint: "81 ilden biri. Listede yoksa olduğu gibi kaydedilir.", example: 'İstanbul', width: 115, options: () => CITIES, freeText: true },
  { key: 'district', header: 'İlçe', aliases: ['İlçe / Bölge', 'Bölge'], hint: 'İsteğe bağlı.', example: 'Tuzla', width: 115 },
  { key: 'followStatus', header: 'Durum', aliases: ['Takip Durumu', 'Aday Durumu'], hint: 'Takipte veya Pasif. Boşsa Takipte. Farklı bir değer de yazılabilir.', example: 'Takipte', width: 100, options: () => LEAD_FOLLOW_STATUSES, freeText: true },
  { key: 'planning', header: 'Planlama', aliases: ['Plan', 'Sonraki Adım', 'Aksiyon'], hint: 'Örn. Aranacak, Ziyaret edilecek. Serbest metin.', example: 'Ziyaret edilecek', width: 130, options: () => LEAD_PLANNING, freeText: true },
  common.sector,
  { ...common.contactName, required: false, header: 'İlgili Kişi', aliases: ['Yetkili', 'Yetkili Kişi', 'Yetkili Adı Soyadı', 'Ad Soyad', 'Contact'], hint: 'İletişim kurulan kişi.' },
  { ...common.contactTitle, header: 'Ünvan', aliases: ['Unvan', 'Yetkili Ünvanı', 'Görev', 'Pozisyon'] },
  { key: 'reference', header: 'Referans kişi/kaynak', aliases: ['Referans', 'Kaynak', 'Referans Kişi', 'Referans Kaynak', 'Aday Kaynağı'], hint: 'Kim yönlendirdi / nereden geldi. Örn. Fuar, Ahmet Bey.', example: 'İstanbul Ticaret Odası', width: 170 },
  { ...common.packages, header: 'İlgilenilen Ürün/Hizmet Grubu', aliases: ['İlgilenilen Hizmetler', 'İlgilenilen Paketler', 'Hizmet Grubu', 'Ürün/Hizmet', 'Hizmetler', 'Paket Kodları', 'İlgi Alanı'], hint: 'Virgülle ayrılmış hizmet adları veya kodları. Örn. DİİB, Turquality. Tanınmayanlar nota eklenir.', example: 'DİİB, Turquality', width: 200 },
  { key: 'lastContactDate', header: 'Son İletişim Tarihi', aliases: ['Son İletişim', 'İletişim Tarihi'], hint: 'GG.AA.YYYY', example: '02.12.2026', width: 125, date: true },
  common.notes,
  { key: 'lastMeetingDate', header: 'Son Görüşme Tarihi', aliases: ['Son Görüşme', 'Görüşme Tarihi'], hint: 'GG.AA.YYYY', example: '25.11.2026', width: 125, date: true },
  common.phone, common.email,
  ...LEAD_QUESTIONS.map((q) => ({
    key: `q_${q.key}`, header: q.label, aliases: [q.label.replace(/\?$/, ''), q.short], hint: 'Evet veya Hayır. Boş bırakılabilir.', example: q.key === 'hasTurquality' ? 'Hayır' : 'Evet', width: 120, options: () => ['Evet', 'Hayır'],
  })),
  { key: 'taxNumber', header: 'Vergi No / TCKN', aliases: ['Vergi No', 'VKN', 'TCKN', 'Vergi Numarası'], hint: 'Yazılırsa firmanın sertifikaları yüklü listelerden otomatik bulunur.', example: '1234567890', width: 130, text: true },
  { key: 'taxOffice', header: 'Vergi Dairesi', aliases: ['VD'], hint: 'İsteğe bağlı.', example: 'Kozyatağı', width: 130 },
];

export const PACKAGE_COLUMNS: ColumnDef[] = [
  { key: 'code', header: 'Paket Kodu', required: true, aliases: ['Kod', 'Code'], hint: '2-6 karakter, harf/rakam. Sistemde varsa o paket güncellenir, yoksa yeni paket oluşur.', example: 'GMR', width: 105, text: true },
  { key: 'name', header: 'Paket Adı', required: true, aliases: ['Ad', 'Hizmet', 'Hizmet Adı', 'İş Kalemi', 'Paket'], hint: 'Yeni paket için zorunlu. Güncellemede boş bırakılırsa mevcut ad korunur.', example: 'Gümrük Danışmanlığı Plus', width: 230 },
  { key: 'monthlyPrice', header: 'Aylık Fiyat', required: true, aliases: ['Aylık', 'Aylık Ücret', 'Aylık Fiyat (₺)', 'Aylık Fiyat TL'], hint: '₺, KDV hariç. Örn. 12500 veya 12.500', example: '8500', width: 115 },
  { key: 'yearlyPrice', header: 'Yıllık Fiyat', aliases: ['Yıllık', 'Yıllık Ücret', 'Yıllık Fiyat (₺)', 'Yıllık Fiyat TL'], hint: '₺, KDV hariç. Boşsa yeni pakette aylık × 12 atanır.', example: '91800', width: 115 },
  { key: 'description', header: 'Açıklama', aliases: ['Tanım', 'Detay'], hint: 'Kısa açıklama.', example: 'Mevzuat takibi ve aylık danışmanlık.', width: 260 },
  { key: 'features', header: 'Özellikler', aliases: ['Kapsam', 'İçerik', 'Özellik'], hint: 'Noktalı virgül ( ; ) ile ayırın veya hücre içinde alt satıra geçin.', example: 'Aylık rapor; 8 saat danışmanlık; Öncelikli destek', width: 280 },
  { key: 'color', header: 'Renk', aliases: ['Renk Kodu', 'Color'], hint: 'İsteğe bağlı, #RRGGBB biçiminde. Boşsa otomatik atanır.', example: '#0d9488', width: 95 },
  { key: 'active', header: 'Durum', aliases: ['Aktif', 'Aktif mi'], hint: 'Aktif veya Pasif. Boşsa Aktif.', example: 'Aktif', width: 90, options: () => ['Aktif', 'Pasif'] },
];

/** Kesilen faturalar: e-Fatura portalı “Giden Faturalar” Excel çıktısıyla aynı sütunlar. */
export const INVOICE_COLUMNS: ColumnDef[] = [
  { key: 'buyerName', header: 'Alıcı Adı', required: true, aliases: ['Alıcı', 'Alıcı Unvanı', 'Müşteri', 'Firma', 'Firma Adı', 'Cari', 'Unvan'], hint: 'Faturadaki alıcı unvanı. Kayıtlı müşteriyle otomatik eşleşir; eşleşmezse cari bu adla açılır.', example: 'Anadolu Tekstil San. ve Tic. A.Ş.', width: 260, freeText: true, options: (c) => c.customerNames ?? [] },
  { key: 'invoiceNo', header: 'Fatura Numarası', aliases: ['Fatura No', 'Belge No', 'Fatura Numarasi', 'ETTN No'], hint: 'Boş bırakılırsa satır devir (açılış) bakiyesi sayılır. Kayıtlı numaralar mükerrer sayılır.', example: 'MCN2026000000123', width: 160, text: true },
  { key: 'invoiceDate', header: 'Fatura Tarihi', required: true, aliases: ['Tarih', 'Düzenleme Tarihi', 'Belge Tarihi'], hint: 'GG.AA.YYYY', example: '15.03.2026', width: 115, date: true },
  { key: 'createdDate', header: 'Oluşturma Tarihi', aliases: ['Oluşturulma Tarihi', 'Gönderim Tarihi'], hint: 'İsteğe bağlı. GG.AA.YYYY', example: '15.03.2026', width: 125, date: true },
  { key: 'scenario', header: 'Senaryo', aliases: ['Fatura Senaryosu', 'Profil', 'Fatura Tipi'], hint: 'Örn. TICARIFATURA, TEMELFATURA, EARSIVFATURA.', example: 'TICARIFATURA', width: 125, options: () => INVOICE_SCENARIOS, freeText: true },
  { key: 'amount', header: 'Tutar', required: true, aliases: ['Tutar-TL', 'Tutar TL', 'Toplam', 'Ödenecek Tutar', 'Genel Toplam', 'Fatura Tutarı'], hint: '₺. Örn. 11000 veya 11.000,00. İade faturası için eksi yazın.', example: '11000', width: 115, money: true },
];

/** Gelen ödemeler: “firma ödemeleri takibi” Excel'iyle aynı sütunlar. */
export const RECEIPT_COLUMNS: ColumnDef[] = [
  { key: 'payerName', header: 'Firma', required: true, aliases: ['Firma Adı', 'Ödeyen', 'Gönderen', 'Müşteri', 'Alıcı Adı', 'Cari'], hint: 'Ödemeyi yapan firma. Kısaltma da olabilir (örn. İSBA); kayıtlı müşteri ve faturalarla eşleştirilir.', example: 'Anadolu Tekstil', width: 240, freeText: true, options: (c) => c.customerNames ?? [] },
  { key: 'amount', header: 'Miktar', required: true, aliases: ['Tutar', 'Miktar-TL', 'Miktar TL', 'Ödeme Tutarı', 'Tutar-TL'], hint: '₺. Örn. 11000 veya 11.000,00', example: '11000', width: 115, money: true },
  { key: 'date', header: 'Ödeme tarihi', required: true, aliases: ['Tarih', 'Ödeme Tarihi', 'Valör', 'İşlem Tarihi'], hint: 'GG.AA.YYYY', example: '20.03.2026', width: 115, date: true },
  { key: 'account', header: 'Ödenen hesap', aliases: ['Hesap', 'Banka', 'Ödenen Hesap', 'Yatırılan Hesap'], hint: 'Paranın geldiği hesap. Örn. Kuveyt Türk, Halkbank.', example: 'Kuveyt Türk', width: 130, options: (c) => c.accountOptions ?? [], freeText: true },
];

const COLUMNS: Record<Entity, ColumnDef[]> = {
  customers: CUSTOMER_COLUMNS, leads: LEAD_COLUMNS, packages: PACKAGE_COLUMNS, invoices: INVOICE_COLUMNS, receipts: RECEIPT_COLUMNS,
};
export const columnsFor = (e: Entity) => COLUMNS[e];
/** Satırı tanımlayan (mükerrer ve örnek satır kontrolünde kullanılan) sütun */
export const keyColumn = (e: Entity) => ({ packages: 'code', invoices: 'invoiceNo', receipts: 'payerName' } as Partial<Record<Entity, string>>)[e] ?? 'companyName';
/** Örnek ("ÖRNEK - …") değerin yazıldığı sütun */
const exampleKey = (e: Entity) => ({ packages: 'name', invoices: 'buyerName', receipts: 'payerName' } as Partial<Record<Entity, string>>)[e] ?? 'companyName';
/** Bu sütunların hepsi boşsa satır boş sayılır (Excel'deki yardımcı/öneri hücreleri yok sayılır) */
const mainKeys: Partial<Record<Entity, string[]>> = { invoices: ['buyerName', 'invoiceNo', 'amount'], receipts: ['payerName', 'amount', 'date'], leads: ['leadCode', 'companyName'] };
export const ENTITY_LABEL: Record<Entity, { plural: string; singular: string; sheet: string; file: string; base: string }> = {
  customers: { plural: 'Müşteriler', singular: 'müşteri', sheet: 'Müşteriler', file: 'musteri', base: '/customers' },
  leads: { plural: 'Potansiyel Müşteriler', singular: 'potansiyel müşteri', sheet: 'Potansiyel Müşteriler', file: 'potansiyel-musteri', base: '/leads' },
  packages: { plural: 'Hizmet Paketleri', singular: 'paket', sheet: 'Hizmet Paketleri', file: 'hizmet-paketi', base: '/packages' },
  invoices: { plural: 'Faturalar', singular: 'fatura', sheet: 'kesilen faturalar', file: 'kesilen-faturalar', base: '/finance/invoices' },
  receipts: { plural: 'Tahsilatlar', singular: 'tahsilat', sheet: 'firma ödemeleri takibi', file: 'firma-odemeleri', base: '/finance/receipts' },
};

/** Dosya/pano başlığını sütun anahtarına eşler. Önce sütun adı, sonra alternatif adlar denenir. */
export function matchHeader(header: string, columns: ColumnDef[]): string | null {
  const n = norm(header.replace(/\*|\(.*?\)/g, ''));
  if (!n) return null;
  for (const c of columns) if (norm(c.header) === n || norm(c.key) === n) return c.key;
  for (const c of columns) if ((c.aliases ?? []).some((h) => norm(h) === n)) return c.key;
  return null;
}

export const isBlankRow = (r: RawRow) => Object.values(r).every((v) => !v || !v.trim());
const isBlankFor = (e: Entity, r: RawRow) => {
  if (isBlankRow(r)) return true;
  const keys = mainKeys[e];
  if (keys && keys.every((k) => !(r[k] ?? '').trim())) return true;
  // Excel'deki toplam satırları
  const first = norm(r[exampleKey(e)] ?? '');
  return first === 'toplam' || first === 'geneltoplam';
};

/**
 * Hizmetleri kod veya adla bulur. "Gümrük Danışmanlığı / Davası" gibi eğik çizgili
 * adlar bölünmez; bulunamazsa / ve + ile ayrılmış parçalar ayrı ayrı denenir.
 */
function matchPackages(raw: string, packages: ServicePackage[]) {
  const find = (t: string) => {
    const n = norm(t);
    if (!n) return undefined;
    const exact = packages.find((x) => norm(x.code) === n || norm(x.name) === n);
    if (exact || n.length < 3) return exact;
    const pre = packages.filter((x) => norm(x.name).startsWith(n));
    return pre.length === 1 ? pre[0] : undefined;
  };
  const found: ServicePackage[] = []; const unknown: string[] = [];
  const add = (p: ServicePackage) => { if (!found.includes(p)) found.push(p); };
  for (const t of raw.split(/[,;|\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const p = find(t);
    if (p) { add(p); continue; }
    const parts = t.split(/[/+]+/).map((x) => x.trim()).filter(Boolean);
    const hits = parts.map(find);
    if (parts.length > 1 && hits.every(Boolean)) hits.forEach((h) => add(h!)); else unknown.push(t);
  }
  return { found, unknown };
}

// ---------------- Satır doğrulama ----------------
export interface RowResult {
  issues: Record<string, Issue>;
  /** Satırda hata yoksa kaydedilecek veri */
  customer?: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>;
  /** id doluysa mevcut paket güncellenir */
  pkg?: Omit<ServicePackage, 'id' | 'createdAt'> & { id?: string };
  lead?: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>;
  invoice?: Omit<Invoice, 'id' | 'createdAt'>;
  receipt?: Omit<Receipt, 'id' | 'createdAt'>;
  duplicate: boolean;
  hasError: boolean;
}

function commonFields(r: RawRow, ctx: BulkContext, issues: Record<string, Issue>, packagesRequired: boolean, lenient = false) {
  const v = (k: string) => (r[k] ?? '').trim();
  const err = (k: string, msg: string) => { issues[k] = { level: 'error', msg }; };
  const warn = (k: string, msg: string) => { if (!issues[k]) issues[k] = { level: 'warning', msg }; };

  const companyName = v('companyName').replace(/\s+/g, ' ');
  if (!companyName) err('companyName', 'Firma adı zorunludur.');
  else if (/^örnek\b/i.test(companyName)) err('companyName', 'Şablondaki örnek satır. Silin veya kendi verinizle değiştirin.');
  const contactName = v('contactName');
  if (!contactName && !lenient) err('contactName', 'Yetkili adı zorunludur.');
  const email = v('email');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) err('email', 'Geçersiz e-posta adresi.');

  let city = '';
  if (!v('city')) { if (!lenient) err('city', 'Şehir zorunludur.'); }
  else {
    city = CITY_INDEX.get(norm(v('city'))) ?? '';
    if (!city && lenient) { city = v('city'); warn('city', `“${city}” il listesinde yok; olduğu gibi kaydedilecek.`); }
    else if (!city) err('city', `“${v('city')}” tanınmadı. 81 ilden birini yazın.`);
  }

  let sector = '';
  if (v('sector')) {
    const s = SECTOR_INDEX.get(norm(v('sector')));
    if (s) sector = s; else { sector = v('sector'); warn('sector', 'Listede olmayan sektör; olduğu gibi kaydedilecek.'); }
  }

  // Paketler
  const pkgs: ServicePackage[] = [];
  const pm = matchPackages(v('packages'), ctx.packages);
  if (!v('packages') && packagesRequired) err('packages', 'En az bir hizmet kodu girin (örn. GMUS).');
  for (const p of pm.found) {
    if (!p.active) err('packages', `${p.code} paketi pasif.`);
    else pkgs.push(p);
  }
  const bad = pm.unknown;
  if (bad.length && packagesRequired) err('packages', `Tanımsız paket: ${bad.join(', ')}. Geçerli kodlar: ${ctx.packages.filter((p) => p.active).map((p) => p.code).join(', ')}`);

  let billingCycle: BillingCycle = 'monthly';
  if (v('cycle')) { const c = matchOption(v('cycle'), CYCLE_OPTS); if (c) billingCycle = c; else err('cycle', 'Aylık veya Yıllık yazın.'); }

  let discountType: DiscountType = 'percent';
  if (v('discountType')) { const d = matchOption(v('discountType'), DISCOUNT_OPTS); if (d) discountType = d; else err('discountType', 'Yüzde veya Tutar yazın.'); }
  else if (/₺|tl/i.test(v('discountValue'))) discountType = 'amount';
  let discountValue = 0;
  if (v('discountValue')) {
    const n = parseFlexibleNumber(v('discountValue'));
    if (n === null || n < 0) err('discountValue', 'Geçerli, pozitif bir sayı girin.');
    else if (discountType === 'percent' && n > 100) err('discountValue', 'Yüzde indirim 100’ü geçemez.');
    else if (discountType === 'amount' && pkgs.some((p) => n > listPriceFor(p, billingCycle))) err('discountValue', 'Tutar indirimi paketin liste fiyatını aşıyor.');
    else discountValue = n;
  }

  const certificates: string[] = [];
  const badCert: string[] = [];
  for (const t of splitList(v('certificates'))) {
    const c = certIndex().get(norm(t));
    if (!c) badCert.push(t); else if (!certificates.includes(c)) certificates.push(c);
  }
  if (badCert.length) err('certificates', `Tanımsız sertifika: ${badCert.join(', ')}. Geçerli kodlar: ${CERTIFICATES.map((c) => c.code).join(', ')}`);

  let ownerId = ctx.currentUserId;
  if (v('owner')) {
    const u = ctx.users.find((x) => x.email.toLowerCase() === v('owner').toLowerCase() || norm(x.name) === norm(v('owner')));
    if (!u) err('owner', 'Kullanıcı bulunamadı. E-posta veya ad soyad yazın.');
    else if (!u.active) err('owner', `${u.name} pasif kullanıcı.`);
    else ownerId = u.id;
  }

  const duplicate = !!companyName && ctx.existingNames.has(norm(companyName));
  if (duplicate) warn('companyName', 'Bu firma sistemde zaten kayıtlı.');

  return {
    companyName, contactName, email, city, sector, pkgs, unknownPkgs: bad, billingCycle, discountType, discountValue, certificates, ownerId, duplicate,
    contactTitle: v('contactTitle') || undefined, phone: v('phone'),
    tags: splitList(v('tags')), notes: v('notes') || undefined,
  };
}

const ACTIVE_OPTS: { value: 'y' | 'n'; labels: string[] }[] = [
  { value: 'y', labels: ['Aktif', 'Evet', 'E', 'Var', '1', 'true', 'active'] },
  { value: 'n', labels: ['Pasif', 'Hayır', 'H', 'Yok', '0', 'false', 'passive'] },
];

function validatePackageRow(r: RawRow, ctx: BulkContext): RowResult {
  const issues: Record<string, Issue> = {};
  const v = (k: string) => (r[k] ?? '').trim();
  const err = (k: string, msg: string) => { issues[k] = { level: 'error', msg }; };
  const warn = (k: string, msg: string) => { if (!issues[k]) issues[k] = { level: 'warning', msg }; };

  // Kod: Türkçe karakterler sadeleştirilir, büyük harfe çevrilir (diib → DIIB)
  const code = v('code').toLocaleLowerCase('tr-TR').replace(/[çğıiöşüâîû]/g, (c) => TR_MAP[c] ?? c).toUpperCase().replace(/\s+/g, '');
  if (!code) err('code', 'Paket kodu zorunludur.');
  else if (!/^[A-Z0-9-]{2,6}$/.test(code)) err('code', 'Kod 2-6 karakter olmalı; yalnızca harf, rakam ve tire.');
  const existing = code ? ctx.packages.find((p) => p.code.toUpperCase() === code) : undefined;
  if (existing) warn('code', `${existing.code} sistemde kayıtlı: bu satır mevcut paketi güncelleyecek. Boş hücreler mevcut değeri korur.`);

  const name = v('name').replace(/\s+/g, ' ');
  if (/^örnek\b/i.test(name)) err('name', 'Şablondaki örnek satır. Silin veya kendi verinizle değiştirin.');
  else if (!name && !existing) err('name', 'Yeni paket için paket adı zorunludur.');
  else if (name && ctx.packages.some((p) => p !== existing && norm(p.name) === norm(name))) warn('name', 'Aynı adla başka bir paket var.');

  const price = (k: 'monthlyPrice' | 'yearlyPrice') => {
    if (!v(k)) return null;
    const n = parseFlexibleNumber(v(k));
    if (n === null || n <= 0) { err(k, 'Sıfırdan büyük bir tutar girin.'); return null; }
    return Math.round(n * 100) / 100;
  };
  let monthlyPrice = price('monthlyPrice');
  if (monthlyPrice === null && !issues.monthlyPrice) {
    if (existing) monthlyPrice = existing.monthlyPrice; else err('monthlyPrice', 'Aylık fiyat zorunludur.');
  }
  let yearlyPrice = price('yearlyPrice');
  if (yearlyPrice === null && !issues.yearlyPrice) {
    if (existing) yearlyPrice = existing.yearlyPrice;
    else if (monthlyPrice) { yearlyPrice = monthlyPrice * 12; warn('yearlyPrice', `Boş bırakıldı; aylık × 12 = ${yearlyPrice.toLocaleString('tr-TR')} ₺ atanacak.`); }
  }
  if (monthlyPrice && yearlyPrice && yearlyPrice > monthlyPrice * 12) warn('yearlyPrice', 'Yıllık fiyat, 12 aylık toplamdan yüksek.');
  if (monthlyPrice && yearlyPrice && yearlyPrice < monthlyPrice) warn('yearlyPrice', 'Yıllık fiyat aylık fiyattan düşük; doğru mu?');

  let color = existing?.color ?? colorFor(code || name);
  if (v('color')) {
    const c = v('color').startsWith('#') ? v('color') : `#${v('color')}`;
    if (/^#[0-9a-f]{6}$/i.test(c)) color = c.toLowerCase(); else err('color', 'Renk #RRGGBB biçiminde olmalı (örn. #2563eb).');
  }
  let active = existing?.active ?? true;
  if (v('active')) { const a = matchOption(v('active'), ACTIVE_OPTS); if (a) active = a === 'y'; else err('active', 'Aktif veya Pasif yazın.'); }

  const features = v('features') ? v('features').split(/[;|\n]+/).map((x) => x.trim()).filter(Boolean) : existing?.features ?? [];
  const hasError = Object.values(issues).some((i) => i.level === 'error');
  return {
    issues, duplicate: !!existing, hasError,
    pkg: hasError ? undefined : {
      id: existing?.id, code, name: name || existing!.name, description: v('description') || existing?.description || '',
      monthlyPrice: monthlyPrice!, yearlyPrice: yearlyPrice!, features, color, active,
    },
  };
}

export function validateRow(entity: Entity, r: RawRow, ctx: BulkContext): RowResult {
  if (entity === 'packages') return validatePackageRow(r, ctx);
  if (entity === 'invoices') return validateInvoiceRow(r, ctx);
  if (entity === 'receipts') return validateReceiptRow(r, ctx);
  const issues: Record<string, Issue> = {};
  const v = (k: string) => (r[k] ?? '').trim();
  const f = commonFields(r, ctx, issues, entity === 'customers', entity === 'leads');
  let duplicate = f.duplicate;

  if (entity === 'customers') {
    const taxNumber = v('taxNumber').replace(/\s/g, '');
    if (taxNumber && !/^\d{10,11}$/.test(taxNumber)) issues.taxNumber = { level: 'error', msg: 'Vergi no 10, TCKN 11 haneli olmalıdır.' };
    else if (taxNumber && ctx.existingTaxNumbers.has(taxNumber)) { issues.taxNumber = { level: 'warning', msg: 'Bu vergi numarası sistemde kayıtlı.' }; duplicate = true; }
    let startDate = today();
    if (v('startDate')) { const d = parseFlexibleDate(v('startDate')); if (d) startDate = d; else issues.startDate = { level: 'error', msg: 'Tarih GG.AA.YYYY biçiminde olmalı.' }; }
    let status: CustomerStatus = 'active';
    if (v('status')) { const s = matchOption(v('status'), STATUS_OPTS); if (s) status = s; else issues.status = { level: 'error', msg: 'Aktif, Askıda veya Pasif yazın.' }; }
    const hasError = Object.values(issues).some((i) => i.level === 'error');
    return {
      issues, duplicate, hasError,
      customer: hasError ? undefined : {
        companyName: f.companyName, contactName: f.contactName, contactTitle: f.contactTitle, email: f.email, phone: f.phone,
        city: f.city, district: v('district') || undefined, address: v('address') || undefined, sector: f.sector,
        taxNumber, taxOffice: v('taxOffice'), website: v('website') || undefined, startDate, status, ownerId: f.ownerId,
        tags: f.tags, certificates: f.certificates, notes: f.notes,
        subscriptions: f.pkgs.map((p) => ({
          id: uid('s_'), packageId: p.id, billingCycle: f.billingCycle, startDate,
          listPrice: listPriceFor(p, f.billingCycle), discountType: f.discountType, discountValue: f.discountValue,
          active: status !== 'passive', endDate: status === 'passive' ? today() : undefined,
        })),
      },
    };
  }

  return validateLeadRow(r, ctx, issues, f, duplicate);
}

const FOLLOW_INDEX = new Map(LEAD_FOLLOW_STATUSES.map((x) => [norm(x), x]));
const PLAN_INDEX = new Map(LEAD_PLANNING.map((x) => [norm(x), x]));

function validateLeadRow(r: RawRow, ctx: BulkContext, issues: Record<string, Issue>, f: ReturnType<typeof commonFields>, dup: boolean): RowResult {
  const v = (k: string) => (r[k] ?? '').trim();
  const err = (k: string, msg: string) => { issues[k] = { level: 'error', msg }; };
  const warn = (k: string, msg: string) => { if (!issues[k]) issues[k] = { level: 'warning', msg }; };
  let duplicate = dup;

  const leadCode = v('leadCode') || undefined;
  if (leadCode && ctx.existingLeadCodes?.has(norm(leadCode))) { warn('leadCode', 'Bu Müşteri ID sistemde kayıtlı.'); duplicate = true; }

  const followStatus = v('followStatus') ? FOLLOW_INDEX.get(norm(v('followStatus'))) ?? v('followStatus') : 'Takipte';
  if (v('followStatus') && !FOLLOW_INDEX.has(norm(v('followStatus')))) warn('followStatus', `Listede olmayan durum; “${followStatus}” olarak kaydedilecek.`);
  const planning = v('planning') ? PLAN_INDEX.get(norm(v('planning'))) ?? v('planning').charAt(0).toLocaleUpperCase('tr-TR') + v('planning').slice(1) : undefined;

  const reference = v('reference') || undefined;
  const source: LeadSource = reference ? matchOption(reference, SOURCE_OPTS) ?? 'referral' : 'other';

  const date = (k: string) => {
    if (!v(k)) return undefined;
    const d = parseFlexibleDate(v(k));
    if (!d) err(k, 'Tarih GG.AA.YYYY biçiminde olmalı.');
    return d ?? undefined;
  };
  const lastContactDate = date('lastContactDate');
  const lastMeetingDate = date('lastMeetingDate');

  const profile: Partial<Record<LeadQuestionKey, boolean>> = {};
  for (const q of LEAD_QUESTIONS) {
    const raw = v(`q_${q.key}`);
    if (!raw) continue;
    const a = matchOption(raw, YESNO_OPTS);
    if (a) profile[q.key] = a === 'y'; else err(`q_${q.key}`, 'Evet veya Hayır yazın.');
  }

  let notes = f.notes;
  if (f.unknownPkgs.length) {
    warn('packages', `Tanınmayan hizmet: ${f.unknownPkgs.join(', ')}. Notlara eklenecek.`);
    notes = [notes, `İlgilendiği (tanımsız): ${f.unknownPkgs.join(', ')}`].filter(Boolean).join('\n');
  }
  const taxNumber = v('taxNumber').replace(/\s/g, '');
  if (taxNumber && !/^\d{10,11}$/.test(taxNumber)) err('taxNumber', 'Vergi no 10, TCKN 11 haneli olmalıdır.');
  else if (taxNumber && ctx.existingTaxNumbers.has(taxNumber)) { warn('taxNumber', 'Bu vergi numarası sistemde kayıtlı.'); duplicate = true; }
  const certificates = [...f.certificates];
  if (profile.hasDiib && !certificates.includes('DIIB')) certificates.push('DIIB');

  const hasError = Object.values(issues).some((i) => i.level === 'error');
  return {
    issues, duplicate, hasError,
    lead: hasError ? undefined : {
      leadCode, companyName: f.companyName, taxNumber: taxNumber || undefined, taxOffice: v('taxOffice') || undefined, contactName: f.contactName, contactTitle: f.contactTitle, email: f.email, phone: f.phone,
      city: f.city, district: v('district') || undefined, sector: f.sector, followStatus, planning, reference, source,
      stage: 'new', probability: LEAD_STAGES[0].probability, lastContactDate, lastMeetingDate, profile,
      ownerId: f.ownerId, tags: f.tags, certificates, notes,
      interests: f.pkgs.map((p) => ({ packageId: p.id, billingCycle: f.billingCycle, discountType: f.discountType, discountValue: f.discountValue })),
    },
  };
}

function matchParty(name: string, ctx: BulkContext, key: string, warn: (k: string, m: string) => void, custName: (id: string) => string) {
  const m = ctx.customerIndex ? matchCustomer(name, ctx.customerIndex) : { how: 'none' as const };
  if (m.how === 'none') warn(key, 'Kayıtlı müşteriyle eşleşmedi; cari bu adla açılacak (sonradan müşteriye bağlayabilirsiniz).');
  else if (m.how === 'prefix') warn(key, `“${custName(m.id!)}” müşterisiyle eşleştirildi.`);
  return m.id;
}

function moneyField(v: string, k: string, err: (k: string, m: string) => void, required = true) {
  if (!v) { if (required) err(k, 'Tutar zorunludur.'); return null; }
  const n = parseFlexibleNumber(v);
  if (n === null) { err(k, 'Geçerli bir tutar girin (örn. 11.000,00).'); return null; }
  return round2(n);
}

function validateInvoiceRow(r: RawRow, ctx: BulkContext): RowResult {
  const issues: Record<string, Issue> = {};
  const v = (k: string) => (r[k] ?? '').trim();
  const err = (k: string, msg: string) => { issues[k] = { level: 'error', msg }; };
  const warn = (k: string, msg: string) => { if (!issues[k]) issues[k] = { level: 'warning', msg }; };
  const custName = (id: string) => ctx.customerLabel?.get(id) ?? '';

  const buyerName = v('buyerName').replace(/\s+/g, ' ');
  let customerId: string | undefined;
  if (!buyerName) err('buyerName', 'Alıcı adı zorunludur.');
  else if (/^örnek\b/i.test(buyerName)) err('buyerName', 'Şablondaki örnek satır. Silin veya kendi verinizle değiştirin.');
  else customerId = matchParty(buyerName, ctx, 'buyerName', warn, custName);

  const invoiceNo = v('invoiceNo').replace(/\s+/g, '').toUpperCase();
  const kind: Invoice['kind'] = invoiceNo ? 'invoice' : 'opening';
  let duplicate = false;
  if (!invoiceNo) warn('invoiceNo', 'Fatura numarası boş: devir (açılış) bakiyesi olarak kaydedilecek.');
  else if (ctx.existingInvoiceNos?.has(invoiceNo)) { warn('invoiceNo', 'Bu fatura numarası sistemde kayıtlı.'); duplicate = true; }

  let invoiceDate = '';
  if (!v('invoiceDate')) err('invoiceDate', 'Fatura tarihi zorunludur.');
  else { const d = parseFlexibleDate(v('invoiceDate')); if (d) invoiceDate = d; else err('invoiceDate', 'Tarih GG.AA.YYYY biçiminde olmalı.'); }
  let createdDate: string | undefined;
  if (v('createdDate')) { const d = parseFlexibleDate(v('createdDate')); if (d) createdDate = d; else err('createdDate', 'Tarih GG.AA.YYYY biçiminde olmalı.'); }

  const amount = moneyField(v('amount'), 'amount', err);
  if (amount === 0) err('amount', 'Tutar sıfır olamaz.');
  else if (amount !== null && amount < 0) warn('amount', 'Eksi tutar (iade) cari bakiyeden düşülecek.');

  const hasError = Object.values(issues).some((i) => i.level === 'error');
  return {
    issues, duplicate, hasError,
    invoice: hasError ? undefined : {
      kind, customerId, buyerName, invoiceNo, invoiceDate, createdDate, scenario: v('scenario').toUpperCase().replace(/[İ]/g, 'I') || undefined, amount: amount!,
      note: kind === 'opening' ? 'Devreden bakiye' : undefined,
    },
  };
}

function validateReceiptRow(r: RawRow, ctx: BulkContext): RowResult {
  const issues: Record<string, Issue> = {};
  const v = (k: string) => (r[k] ?? '').trim();
  const err = (k: string, msg: string) => { issues[k] = { level: 'error', msg }; };
  const warn = (k: string, msg: string) => { if (!issues[k]) issues[k] = { level: 'warning', msg }; };
  const custName = (id: string) => ctx.customerLabel?.get(id) ?? '';

  const payerName = v('payerName').replace(/\s+/g, ' ');
  let customerId: string | undefined;
  if (!payerName) err('payerName', 'Firma adı zorunludur.');
  else if (/^örnek\b/i.test(payerName)) err('payerName', 'Şablondaki örnek satır. Silin veya kendi verinizle değiştirin.');
  else customerId = matchParty(payerName, ctx, 'payerName', warn, custName);

  const amount = moneyField(v('amount'), 'amount', err);
  if (amount !== null && amount <= 0) err('amount', 'Tutar sıfırdan büyük olmalı.');
  let date = '';
  if (!v('date')) err('date', 'Ödeme tarihi zorunludur.');
  else { const d = parseFlexibleDate(v('date')); if (d) date = d; else err('date', 'Tarih GG.AA.YYYY biçiminde olmalı.'); }
  if (date && date > today()) warn('date', 'İleri tarihli ödeme.');
  const account = normalizeBankAccount(v('account'), ctx.accountOptions ?? []) || undefined;

  let duplicate = false;
  if (payerName && amount && date && ctx.existingReceiptKeys?.has(receiptKey({ customerId, payerName, date, amount }))) {
    warn('amount', 'Aynı firma, tarih ve tutarla bir tahsilat zaten kayıtlı.');
    duplicate = true;
  }
  const hasError = Object.values(issues).some((i) => i.level === 'error');
  return { issues, duplicate, hasError, receipt: hasError ? undefined : { customerId, payerName, amount: amount!, date, account } };
}

/** Tüm satırları doğrular; dosya içi mükerrer firma adlarını da işaretler. */
export function validateRows(entity: Entity, rows: RawRow[], ctx: BulkContext): (RowResult | null)[] {
  const seen = new Map<string, number>();
  return rows.map((r, i) => {
    if (isBlankFor(entity, r)) return null;
    const res = validateRow(entity, r, ctx);
    if (entity === 'receipts') return res; // aynı gün aynı tutarda iki ödeme olabilir
    const kc = keyColumn(entity);
    const key = norm(r[kc] ?? '');
    if (key) {
      if (seen.has(key)) {
        if (entity === 'packages' || entity === 'invoices') {
          // Aynı kod/numara iki kez: hangisinin geçerli olacağı belirsiz, hata say
          res.issues[kc] = { level: 'error', msg: `Aynı ${entity === 'packages' ? 'paket kodu' : 'fatura numarası'} ${seen.get(key)! + 1}. satırda da var.` };
          res.hasError = true; res.pkg = undefined; res.invoice = undefined;
        } else {
          if (!res.issues[kc]) res.issues[kc] = { level: 'warning', msg: `Aynı firma ${seen.get(key)! + 1}. satırda da var.` };
          res.duplicate = true;
        }
      } else seen.set(key, i);
    }
    return res;
  });
}

// ---------------- Pano (smart paste) ----------------
/** Excel/Sheets'ten kopyalanan sekmeyle ayrılmış metni (tırnaklı çok satırlı hücreler dahil) ayrıştırır. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = []; let cell = ''; let q = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export function detectDelimiter(text: string): string {
  const line = text.replace(/^﻿/, '').split(/\r?\n/).find((l) => l.trim()) ?? '';
  const count = (d: string) => line.split(d).length - 1;
  return (['\t', ';', ','] as const).reduce((best, d) => (count(d) > count(best) ? d : best), '\t' as string);
}

/** Bir satırın başlık satırı olup olmadığını belirler; öyleyse sütun eşlemesini döndürür. */
export function headerMapping(cells: string[], columns: ColumnDef[]): (string | null)[] | null {
  const map = cells.map((c) => matchHeader(c, columns));
  const hits = map.filter(Boolean).length;
  return hits >= 2 || (hits >= 1 && cells.length === 1) ? map : null;
}

// ---------------- Dosya okuma ----------------
export interface ParsedFile { headers: string[]; rows: string[][]; sheetName?: string }

async function loadExcel() {
  const mod = await import('exceljs');
  return (mod.default ?? mod) as typeof import('exceljs');
}

function cellToString(v: CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return `${pad(v.getUTCDate())}.${pad(v.getUTCMonth() + 1)}.${v.getUTCFullYear()}`;
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6);
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır';
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('').trim();
    if ('formula' in v || 'sharedFormula' in v) return cellToString((v as { result?: CellValue }).result ?? null);
    if ('text' in v) return String((v as { text: unknown }).text ?? '').trim();
    if ('error' in v) return '';
  }
  return String(v);
}

export async function parseFile(file: File, entity: Entity): Promise<ParsedFile> {
  const name = file.name.toLowerCase();
  const columns = columnsFor(entity);
  if (name.endsWith('.xls')) throw new Error('Eski .xls biçimi desteklenmiyor. Dosyayı Excel’de “Farklı Kaydet → .xlsx” ile kaydedip tekrar deneyin.');
  if (name.endsWith('.xlsx')) {
    const ExcelJS = await loadExcel();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const skip = new Set(['listeler', 'aciklama']);
    const sheets = wb.worksheets.filter((w) => !skip.has(norm(w.name)));
    if (sheets.length === 0) throw new Error('Dosyada okunabilir sayfa bulunamadı.');
    const read = (ws: (typeof sheets)[number]) => {
      const matrix: string[][] = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        const cells: string[] = [];
        for (let c = 1; c <= ws.columnCount; c++) cells.push(cellToString(row.getCell(c).value));
        matrix.push(cells);
      });
      return matrix;
    };
    // Birden çok sayfa varsa (örn. faturalar + ödemeler aynı dosyada) başlıkları en iyi eşleşen sayfa seçilir
    const scored = sheets.map((ws) => {
      const m = read(ws);
      const score = Math.max(0, ...m.slice(0, 10).map((r) => r.filter((c) => matchHeader(c, columns)).length));
      return { ws, m, score: score + (norm(ws.name) === norm(ENTITY_LABEL[entity].sheet) ? 0.5 : 0) };
    });
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
    return toParsed(best.m, columns, best.ws.name);
  }
  if (name.endsWith('.csv') || name.endsWith('.txt') || name.endsWith('.tsv')) {
    const buf = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buf);
    // Türkçe Excel'in ANSI (Windows-1254) kaydettiği CSV'ler için yedek çözümleme
    if (text.includes('�')) text = new TextDecoder('windows-1254').decode(buf);
    return toParsed(parseDelimited(text, detectDelimiter(text)), columns);
  }
  throw new Error('Desteklenen biçimler: .xlsx, .csv');
}

function toParsed(matrix: string[][], columns: ColumnDef[], sheetName?: string): ParsedFile {
  const rows = matrix.filter((r) => r.some((c) => c.trim()));
  if (rows.length === 0) throw new Error('Dosya boş görünüyor.');
  // İlk 10 satır içinde başlık satırını ara (üstte açıklama satırları olabilir)
  let hi = rows.slice(0, 10).findIndex((r) => headerMapping(r, columns));
  if (hi < 0) hi = 0;
  const width = Math.max(...rows.map((r) => r.length));
  const headers = Array.from({ length: width }, (_, i) => (rows[hi][i] ?? '').trim() || `Sütun ${i + 1}`);
  const body = rows.slice(hi + 1).map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim()));
  // Sondaki tamamen boş sütunları at
  let last = width - 1;
  while (last > 0 && headers[last].startsWith('Sütun ') && body.every((r) => !r[last])) last--;
  return { headers: headers.slice(0, last + 1), rows: body.map((r) => r.slice(0, last + 1)), sheetName };
}

// ---------------- Şablonlar ----------------
const save = (blob: Blob, filename: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

const exampleRow = (entity: Entity, ctx: BulkContext) => columnsFor(entity).map((c) => {
  if (c.key === exampleKey(entity)) return `ÖRNEK - ${c.example}`;
  if (c.key === 'owner') return ctx.users.find((u) => u.id === ctx.currentUserId)?.email ?? c.example;
  if (c.key === 'packages' && entity === 'customers') return ctx.packages.filter((p) => p.active).slice(0, 2).map((p) => p.code).join(', ');
  return c.example;
});

export function downloadCsvTemplate(entity: Entity, ctx: BulkContext) {
  const cols = columnsFor(entity);
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = [cols.map((c) => esc(c.header + (c.required ? ' *' : ''))).join(';'), exampleRow(entity, ctx).map(esc).join(';')];
  save(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${ENTITY_LABEL[entity].file}-sablonu.csv`);
}

export async function downloadXlsxTemplate(entity: Entity, ctx: BulkContext) {
  const ExcelJS = await loadExcel();
  const cols = columnsFor(entity);
  const wb: Workbook = new ExcelJS.Workbook();
  wb.creator = 'GümrükCRM';
  wb.created = new Date();
  const label = ENTITY_LABEL[entity];

  // --- Veri sayfası ---
  const ws = wb.addWorksheet(label.sheet, { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.header + (c.required ? ' *' : ''), key: c.key, width: Math.max(12, Math.round(c.width / 7)) }));
  const head = ws.getRow(1);
  head.height = 26;
  head.eachCell((cell: Cell, i: number) => {
    const c = cols[i - 1];
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.required ? 'FF1D4ED8' : 'FF334155' } };
    cell.alignment = { vertical: 'middle' };
    cell.note = { texts: [{ text: `${c.required ? 'Zorunlu. ' : ''}${c.hint}` }] };
  });
  // Tarih sütunlarında örnek değer gerçek tarih hücresi olsun (Excel tarih doğrulamasıyla uyumlu)
  const ex = ws.addRow(exampleRow(entity, ctx).map((v, i) => {
    const iso = cols[i].date ? parseFlexibleDate(v) : null;
    return iso ? new Date(`${iso}T00:00:00Z`) : v;
  }));
  ex.font = { italic: true, color: { argb: 'FF64748B' } };

  // --- Listeler sayfası (açılır listelerin kaynağı) ---
  const lists = wb.addWorksheet('Listeler');
  const listCols: { title: string; values: string[] }[] = [];
  const addList = (title: string, values: string[]) => { listCols.push({ title, values }); return listCols.length; };
  const refs: Record<string, string> = {};
  const colLetter = (n: number) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  for (const c of cols) {
    if (!c.options || c.multi) continue;
    const values = c.options(ctx);
    const idx = addList(c.header, values);
    refs[c.key] = `Listeler!$${colLetter(idx)}$2:$${colLetter(idx)}$${values.length + 1}`;
  }
  const finance = entity === 'invoices' || entity === 'receipts';
  const listPkgs = entity === 'packages' ? ctx.packages : ctx.packages.filter((p) => p.active);
  const pkgPrefix = entity === 'packages' ? 'Mevcut ' : '';
  if (!finance) {
    addList(`${pkgPrefix}Hizmet Kodu`, listPkgs.map((p) => p.code));
    addList(`${pkgPrefix}Hizmet Adı`, listPkgs.map((p) => p.name));
  }
  if (entity === 'packages' || entity === 'customers') {
    addList('Aylık Fiyat (₺)', listPkgs.map((p) => String(p.monthlyPrice)));
    addList('Yıllık Fiyat (₺)', listPkgs.map((p) => String(p.yearlyPrice)));
  }
  if (entity === 'customers') {
    addList('Sertifika Kodu', CERTIFICATES.map((c) => c.code));
    addList('Sertifika Adı', CERTIFICATES.map((c) => c.name));
  }
  listCols.forEach((lc, i) => {
    const col = lists.getColumn(i + 1);
    col.width = Math.min(40, Math.max(14, ...lc.values.map((v) => v.length + 2), lc.title.length + 2));
    lists.getCell(1, i + 1).value = lc.title;
    lists.getCell(1, i + 1).font = { bold: true };
    lc.values.forEach((v, r) => { lists.getCell(r + 2, i + 1).value = v; });
  });
  lists.views = [{ state: 'frozen', ySplit: 1 }];

  // --- Hücre kuralları (açılır liste, metin/tarih biçimi) ---
  const MAX = 2000;
  cols.forEach((c, i) => {
    const L = colLetter(i + 1);
    if (c.text) ws.getColumn(i + 1).numFmt = '@';
    if (c.money || (entity === 'packages' && /Price$/.test(c.key))) ws.getColumn(i + 1).numFmt = '#,##0.00';
    if (c.key === 'features' || c.key === 'description') ws.getColumn(i + 1).alignment = { wrapText: true, vertical: 'top' };
    if (c.date) ws.getColumn(i + 1).numFmt = 'dd.mm.yyyy';
    if (!refs[c.key] && !c.date) return;
    for (let r = 2; r <= MAX; r++) {
      const cell = ws.getCell(`${L}${r}`);
      if (refs[c.key]) {
        cell.dataValidation = {
          type: 'list', allowBlank: true, formulae: [refs[c.key]],
          showErrorMessage: !c.freeText, errorStyle: 'stop',
          errorTitle: c.header, error: 'Lütfen listeden bir değer seçin.',
          showInputMessage: true, promptTitle: c.header, prompt: c.hint.slice(0, 250),
        };
      } else if (c.date) {
        cell.dataValidation = {
          type: 'date', operator: 'between', allowBlank: true, formulae: [new Date(Date.UTC(1950, 0, 1)), new Date(Date.UTC(2100, 11, 31))],
          showErrorMessage: true, errorTitle: c.header, error: 'Geçerli bir tarih girin (GG.AA.YYYY).',
        };
      }
    }
  });

  // --- Açıklama sayfası ---
  const info = wb.addWorksheet('Açıklama');
  info.columns = [{ header: 'Sütun', width: 24 }, { header: 'Zorunlu', width: 10 }, { header: 'Açıklama', width: 70 }, { header: 'Örnek', width: 28 }];
  info.getRow(1).font = { bold: true };
  cols.forEach((c) => info.addRow([c.header, c.required ? 'Evet' : '', c.hint, c.example]));
  info.addRow([]);
  const notes: Record<Entity, string> = {
    packages: 'İlk satırdaki “ÖRNEK” kaydını silin. Başlık satırını değiştirmeyin. Sistemde kayıtlı bir paket kodu yazarsanız o paket güncellenir (boş hücreler mevcut değeri korur); yeni kod yeni paket oluşturur. Mevcut paketler “Listeler” sayfasındadır. Fiyat değişiklikleri mevcut müşterilerin kayıtlı fiyatlarını değiştirmez.',
    customers: `İlk satırdaki “ÖRNEK” kaydını silin. Başlık satırını değiştirmeyin. Hizmet ve sertifika kodları için “Listeler” sayfasına bakın. Bugünün tarihi: ${fmtTrDate(toISODate(new Date()))}`,
    leads: 'İlk satırdaki “ÖRNEK” kaydını silin. Başlık satırını değiştirmeyin. Hizmetleri adıyla veya koduyla, virgülle ayırarak yazın (Listeler sayfası). Evet/Hayır sorularını boş bırakabilirsiniz.',
    invoices: 'İlk satırdaki “ÖRNEK” kaydını silin. e-Fatura portalının “Giden Faturalar” Excel çıktısını da doğrudan yükleyebilirsiniz. Alıcı adı kayıtlı müşteriyle otomatik eşleşir. Fatura numarası boş satır devir (açılış) bakiyesi olarak işlenir; sistemde kayıtlı fatura numaraları mükerrer sayılır.',
    receipts: 'İlk satırdaki “ÖRNEK” kaydını silin. Firma adı kısaltma olabilir (örn. İSBA); kayıtlı müşteri ve faturalarla eşleştirilir. Aynı firma, tarih ve tutarda kayıtlı tahsilat mükerrer sayılır.',
  };
  info.addRow(['Not', '', notes[entity]]);

  const buf = await wb.xlsx.writeBuffer();
  save(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${label.file}-sablonu.xlsx`);
}
