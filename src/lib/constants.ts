import type { CertificateDef, JobTemplate,
  LeadQuestionKey, ActivityType, BillingCycle, CustomerStatus, LeadSource, LeadStage, Permission, Role, TaskPriority,
} from '@/data/types';

/** Demo verisinin üretildiği şehirler (seed çıktısı sabit kalsın diye ayrı tutulur). */
export const SEED_CITIES = [
  'Adana', 'Ankara', 'Antalya', 'Bursa', 'Denizli', 'Edirne', 'Gaziantep', 'Hatay', 'İstanbul', 'İzmir',
  'Kayseri', 'Kocaeli', 'Konya', 'Manisa', 'Mersin', 'Samsun', 'Tekirdağ', 'Trabzon', 'Van', 'Zonguldak',
];

/** Türkiye'nin 81 ili */
export const CITIES = [
  'Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Aksaray', 'Amasya', 'Ankara', 'Antalya', 'Ardahan', 'Artvin',
  'Aydın', 'Balıkesir', 'Bartın', 'Batman', 'Bayburt', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa',
  'Çanakkale', 'Çankırı', 'Çorum', 'Denizli', 'Diyarbakır', 'Düzce', 'Edirne', 'Elazığ', 'Erzincan', 'Erzurum',
  'Eskişehir', 'Gaziantep', 'Giresun', 'Gümüşhane', 'Hakkari', 'Hatay', 'Iğdır', 'Isparta', 'İstanbul', 'İzmir',
  'Kahramanmaraş', 'Karabük', 'Karaman', 'Kars', 'Kastamonu', 'Kayseri', 'Kırıkkale', 'Kırklareli', 'Kırşehir',
  'Kilis', 'Kocaeli', 'Konya', 'Kütahya', 'Malatya', 'Manisa', 'Mardin', 'Mersin', 'Muğla', 'Muş', 'Nevşehir',
  'Niğde', 'Ordu', 'Osmaniye', 'Rize', 'Sakarya', 'Samsun', 'Siirt', 'Sinop', 'Sivas', 'Şanlıurfa', 'Şırnak',
  'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli', 'Uşak', 'Van', 'Yalova', 'Yozgat', 'Zonguldak',
];

/** Ticaret Bakanlığı'nın gümrük ve ihracat tarafında verdiği belge / statüler. */
export const DEFAULT_CERTIFICATES: CertificateDef[] = [
  { code: 'DIIB', short: 'DİİB', name: 'Dahilde İşleme İzin Belgesi (D1)', group: 'İhracat', color: '#0d9488', description: 'İhracat amaçlı ithalatta vergisiz girdi temini. Bakanlık her ay yayımlar (D1).' },
  { code: 'YISTB', short: 'Yurt İçi Satış ve Teslim', name: 'Yurt İçi Satış ve Teslim Belgesi (D3)', group: 'İhracat', color: '#16a34a', description: 'İhracat sayılan yurt içi satış ve teslimler için verilir. Bakanlık her ay yayımlar (D3).' },
  { code: 'HIIB', short: 'HİİB', name: 'Hariçte İşleme İzin Belgesi (H1)', group: 'İhracat', color: '#ea580c', description: 'Eşyanın işlenmek üzere geçici ihraç edilip geri getirilmesi. Bakanlık her ay yayımlar (H1).' },
  { code: 'VRHIB', short: 'VRHİB', name: 'Vergi, Resim ve Harç İstisnası Belgesi', group: 'İhracat', color: '#db2777', description: 'İhracat ve döviz kazandırıcı faaliyetlerde vergi, resim ve harç istisnası.' },
  { code: 'DTSS', short: 'Dış Ticaret Sermaye Şirketi', name: 'Dış Ticaret Sermaye Şirketi Statüsü', group: 'İhracat', color: '#4f46e5', description: 'Yüksek ihracat hacimli şirketlere verilen statü. Liste Resmî Gazete’de yayımlanır.' },
  { code: 'YYS', short: 'YYS (AEO)', name: 'Yetkilendirilmiş Yükümlü Sertifikası', group: 'Gümrük', color: '#2563eb', description: 'Gümrük işlemlerinde basitleştirme ve güvenlik kolaylıkları sağlayan AEO statüsü. Bakanlık firma listesini yayımlar.' },
  { code: 'OKSB', short: 'Onaylanmış Kişi', name: 'Onaylanmış Kişi Statü Belgesi', group: 'Gümrük', color: '#ca8a04', description: 'Gümrük işlemlerinde basitleştirilmiş usullerden yararlanma statüsü.' },
  { code: 'OI', short: 'Onaylanmış İhracatçı', name: 'Onaylanmış İhracatçı Yetkisi', group: 'Gümrük', color: '#0891b2', description: 'Menşe beyanını fatura üzerinde yapabilme yetkisi.' },
  { code: 'IG', short: 'İzinli Gönderici', name: 'İzinli Gönderici Yetkisi', group: 'Gümrük', color: '#7c3aed', description: 'Transit rejimde eşyayı kendi tesisinden gönderebilme yetkisi. Bakanlık firma listesini yayımlar.' },
  { code: 'IA', short: 'İzinli Alıcı', name: 'İzinli Alıcı Yetkisi', group: 'Gümrük', color: '#9333ea', description: 'Transit eşyayı kendi tesisinde teslim alabilme yetkisi.' },
];
/** v13 ile kaldırılan, bakanlıkça verilmeyen eski hazır sertifikalar */
export const REMOVED_CERTIFICATES = ['ISO9001', 'ISO14001', 'ISO27001', 'ISO22000', 'CE', 'TSE', 'HELAL'];
/** Bakanlığın aylık listesindeki belge no ön eki (2026/D1-00000) → sertifika kodu */
export const DOC_PREFIX_CERT: Record<string, string> = { D1: 'DIIB', D3: 'YISTB', H1: 'HIIB' };
export const MINISTRY_LIST_URL = 'https://ticaret.gov.tr/destekler/destek-yonetim-sistemi-dys/resmi-gazetede-yayimlanan-belge-listeleri-d1-d3-h1';
/** Güncel sertifika listesi: veritabanındaki tanımlarla eşitlenir (bkz. setCertificateRegistry) */
export const CERTIFICATES: CertificateDef[] = [...DEFAULT_CERTIFICATES];
export const CERT_MAP: Record<string, CertificateDef> = Object.fromEntries(CERTIFICATES.map((c) => [c.code, c]));
export const CERT_GROUPS = ['İhracat', 'Gümrük', 'Diğer'];
/** Veritabanı değiştiğinde çağrılır; listeyi ve haritayı yerinde günceller (tüm ekranlar aynı listeyi görür). */
export function setCertificateRegistry(list: CertificateDef[] | undefined) {
  const next = list?.length ? list : DEFAULT_CERTIFICATES;
  if (next.length === CERTIFICATES.length && next.every((c, i) => c === CERTIFICATES[i])) return;
  CERTIFICATES.splice(0, CERTIFICATES.length, ...next);
  Object.keys(CERT_MAP).forEach((k) => delete CERT_MAP[k]);
  next.forEach((c) => { CERT_MAP[c.code] = c; });
}

export const SECTORS = [
  'Tekstil', 'Otomotiv Yan Sanayi', 'Gıda', 'Kimya', 'Makine', 'Elektronik', 'Mobilya', 'İnşaat Malzemeleri',
  'Medikal', 'E-ticaret', 'Tarım', 'Lojistik', 'Ambalaj', 'Enerji',
];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Yönetici (Admin)',
  manager: 'Müdür',
  sales: 'Satış Temsilcisi',
  accounting: 'Muhasebe',
  viewer: 'Görüntüleyici',
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: 'Tüm modüllere tam erişim, kullanıcı ve yetki yönetimi.',
  manager: 'Müşteri, aday, paket ve raporları yönetir; kullanıcı yönetemez.',
  sales: 'Müşteri ve aday kaydı açar, düzenler, görev ve aktivite girer.',
  accounting: 'Ödemeleri takip eder, tahsilat işler, raporları görür.',
  viewer: 'Yalnızca okuma yetkisi.',
};

export const PERMISSION_GROUPS: { group: string; items: { key: Permission; label: string }[] }[] = [
  { group: 'Genel', items: [
    { key: 'dashboard.view', label: 'Gösterge panelini görüntüle' },
    { key: 'reports.view', label: 'Raporları görüntüle' },
    { key: 'export.data', label: 'Veri dışa aktar (CSV)' },
  ] },
  { group: 'Müşteriler', items: [
    { key: 'customers.view', label: 'Görüntüle' },
    { key: 'customers.create', label: 'Oluştur' },
    { key: 'customers.edit', label: 'Düzenle' },
    { key: 'customers.delete', label: 'Sil' },
  ] },
  { group: 'Potansiyel Müşteriler', items: [
    { key: 'leads.view', label: 'Görüntüle' },
    { key: 'leads.create', label: 'Oluştur' },
    { key: 'leads.edit', label: 'Düzenle' },
    { key: 'leads.delete', label: 'Sil' },
  ] },
  { group: 'Finans', items: [
    { key: 'payments.view', label: 'Ödemeleri görüntüle' },
    { key: 'payments.edit', label: 'Tahsilat işle' },
    { key: 'balance.view', label: 'Cari bakiyeyi görüntüle' },
    { key: 'invoices.view', label: 'Faturaları görüntüle' },
    { key: 'invoices.edit', label: 'Fatura ekle / düzenle' },
    { key: 'receipts.view', label: 'Tahsilatları görüntüle' },
    { key: 'receipts.edit', label: 'Tahsilat ekle / düzenle' },
  ] },
  { group: 'Sertifikalar', items: [
    { key: 'certificates.view', label: 'Görüntüle' },
    { key: 'certificates.manage', label: 'Ekle / düzenle / sil' },
  ] },
  { group: 'Hizmet Paketleri', items: [
    { key: 'packages.view', label: 'Görüntüle' },
    { key: 'packages.manage', label: 'Paket & fiyat yönet' },
  ] },
  { group: 'Görevler', items: [
    { key: 'tasks.view', label: 'Görüntüle' },
    { key: 'tasks.manage', label: 'Oluştur / düzenle' },
  ] },
  { group: 'Kişiler & Kartvizitler', items: [
    { key: 'contacts.view', label: 'Kişileri görüntüle' },
    { key: 'contacts.manage', label: 'Kişi ekle / düzenle / sil' },
    { key: 'cards.manage', label: 'Kartvizit tara / kaydet' },
  ] },
  { group: 'Takvim & Hatırlatıcılar', items: [
    { key: 'calendar.view', label: 'Ekip takvimini görüntüle' },
    { key: 'calendar.manage', label: 'Etkinlik / hatırlatıcı oluştur' },
  ] },
  { group: 'İş Takibi', items: [
    { key: 'jobs.view', label: 'İşleri görüntüle' },
    { key: 'jobs.manage', label: 'İş aç, görevlendir, düzenle' },
  ] },
  { group: 'Teklif & Sözleşme', items: [
    { key: 'documents.view', label: 'Teklif, sözleşme ve broşürleri görüntüle' },
    { key: 'documents.manage', label: 'Teklif / sözleşme hazırla, şablon yönet' },
  ] },
  { group: 'Dosyalar & Notlar', items: [
    { key: 'files.view', label: 'Dosyaları görüntüle / indir' },
    { key: 'files.manage', label: 'Dosya yükle / sil' },
    { key: 'notes.view', label: 'Çalışma notlarını görüntüle' },
    { key: 'notes.manage', label: 'Çalışma notu yaz / düzenle' },
  ] },
  { group: 'İletişim & Saha', items: [
    { key: 'messages.send', label: 'Toplu e-posta gönder' },
    { key: 'routes.view', label: 'Harita & rota planlama' },
  ] },
  { group: 'Yönetim', items: [
    { key: 'users.manage', label: 'Kullanıcı yönetimi' },
    { key: 'settings.manage', label: 'Ayarlar & bildirimler' },
    { key: 'audit.view', label: 'Denetim kaydı' },
  ] },
];

export const ALL_PERMISSIONS: Permission[] = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));

/**
 * Kullanıcı yetkileri menü sekmesi bazında, onay kutularıyla atanır.
 * Her satır bir menü sekmesi: görüntüleme, ekleme/düzenleme ve silme yetkileri ayrı işaretlenir.
 */
export interface MenuPermRow { label: string; view: Permission; edit?: Permission[]; del?: Permission; editLabel?: string; hint?: string }
export const MENU_PERMISSIONS: { section: string; rows: MenuPermRow[] }[] = [
  { section: 'Ana Menü', rows: [
    { label: 'Gösterge Paneli', view: 'dashboard.view' },
    { label: 'Müşteriler', view: 'customers.view', edit: ['customers.create', 'customers.edit'], del: 'customers.delete' },
    { label: 'Potansiyel Müşteriler', view: 'leads.view', edit: ['leads.create', 'leads.edit'], del: 'leads.delete' },
    { label: 'Kişiler', view: 'contacts.view', edit: ['contacts.manage'], editLabel: 'Ekle / düzenle / sil' },
    { label: 'Takvim', view: 'calendar.view', edit: ['calendar.manage'] },
    { label: 'Yapılacaklar', view: 'tasks.view', edit: ['tasks.manage'] },
    { label: 'İş Takibi', view: 'jobs.view', edit: ['jobs.manage'], editLabel: 'İş aç / görevlendir / düzenle' },
    { label: 'Teklif & Sözleşme', view: 'documents.view', edit: ['documents.manage'] },
  ] },
  { section: 'Saha & İletişim', rows: [
    { label: 'Toplu E-posta', view: 'messages.send', hint: 'Görüntüleyen e-posta gönderebilir' },
    { label: 'Harita & Rota', view: 'routes.view' },
    { label: 'Kartvizitler', view: 'cards.manage', hint: 'Tarama ve kaydetme dahil' },
  ] },
  { section: 'Finans', rows: [
    { label: 'Cari Bakiye', view: 'balance.view' },
    { label: 'Faturalar', view: 'invoices.view', edit: ['invoices.edit'] },
    { label: 'Tahsilatlar', view: 'receipts.view', edit: ['receipts.edit'] },
    { label: 'Ödeme Planı', view: 'payments.view', edit: ['payments.edit'], editLabel: 'Ödeme işle' },
  ] },
  { section: 'Hizmetler & Analiz', rows: [
    { label: 'Hizmet Paketleri', view: 'packages.view', edit: ['packages.manage'] },
    { label: 'Sertifikalar', view: 'certificates.view', edit: ['certificates.manage'] },
    { label: 'Çalışma Notları', view: 'notes.view', edit: ['notes.manage'] },
    { label: 'Raporlar', view: 'reports.view' },
  ] },
  { section: 'Yönetim', rows: [
    { label: 'Kullanıcılar', view: 'users.manage', hint: 'Kullanıcı ekler ve yetki verir' },
    { label: 'Ayarlar', view: 'settings.manage' },
    { label: 'Denetim kaydı', view: 'audit.view' },
  ] },
  { section: 'Genel', rows: [
    { label: 'Dosyalar', view: 'files.view', edit: ['files.manage'], editLabel: 'Yükle / sil' },
    { label: 'Excel / CSV dışa aktarma', view: 'export.data' },
  ] },
];

const foldTr = (v: string) => v.toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
/** Yetki listesini Excel için okunur metne çevirir: "Müşteriler (düzenle, sil); Kişiler; …" */
export function permissionsToText(list: Permission[] | undefined): string {
  const s = new Set(list ?? []);
  return MENU_PERMISSIONS.flatMap((sec) => sec.rows).filter((r) => s.has(r.view)).map((r) => {
    const extra = [r.edit && r.edit.every((p) => s.has(p)) ? 'düzenle' : '', r.del && s.has(r.del) ? 'sil' : ''].filter(Boolean);
    return extra.length ? `${r.label} (${extra.join(', ')})` : r.label;
  }).join('; ');
}
/** Metni yetki listesine çevirir; tanınmayan sekme adlarını döndürür. */
export function textToPermissions(text: string): { perms: Permission[]; unknown: string[] } {
  const rows = MENU_PERMISSIONS.flatMap((sec) => sec.rows);
  const out = new Set<Permission>(); const unknown: string[] = [];
  for (const part of text.split(/[;\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const m = part.match(/^(.*?)\s*(?:\((.*)\))?$/);
    const name = foldTr(m?.[1] ?? part); const extra = foldTr(m?.[2] ?? '');
    const r = rows.find((x) => foldTr(x.label) === name);
    if (!r) { unknown.push(part); continue; }
    out.add(r.view);
    if (r.edit && /düzenle|duzenle|ekle|edit/.test(extra)) r.edit.forEach((p) => out.add(p));
    if (r.del && /sil|delete/.test(extra)) { r.edit?.forEach((p) => out.add(p)); out.add(r.del); }
  }
  return { perms: [...out], unknown };
}

/** Eski (birleşik) yetkileri sekme bazlı yetkilere açar: ödeme → cari/fatura/tahsilat, rapor → sertifika. */
export function expandPermissions(list: Permission[]): Permission[] {
  const s = new Set(list);
  if (s.has('payments.view')) ['balance.view', 'invoices.view', 'receipts.view'].forEach((p) => s.add(p as Permission));
  if (s.has('payments.edit')) ['invoices.edit', 'receipts.edit'].forEach((p) => s.add(p as Permission));
  if (s.has('reports.view')) s.add('certificates.view');
  if (s.has('customers.edit') && s.has('certificates.view')) s.add('certificates.manage');
  // Görüntüleme yetkisi olmayan sekmenin ekleme/düzenleme/silme yetkileri anlamsızdır
  for (const r of MENU_PERMISSIONS.flatMap((x) => x.rows)) if (!s.has(r.view)) [...(r.edit ?? []), ...(r.del ? [r.del] : [])].forEach((p) => s.delete(p));
  return [...s];
}

/** v10 ile gelen modüllerin rollere varsayılan yetkileri (mevcut kurulumlara da eklenir). */
export const NEW_MODULE_DEFAULTS: Record<'manager' | 'sales' | 'accounting' | 'viewer', Permission[]> = {
  manager: ['contacts.view', 'contacts.manage', 'cards.manage', 'calendar.view', 'calendar.manage', 'jobs.view', 'jobs.manage',
    'documents.view', 'documents.manage', 'files.view', 'files.manage', 'notes.view', 'notes.manage', 'routes.view'],
  sales: ['contacts.view', 'contacts.manage', 'cards.manage', 'calendar.view', 'calendar.manage', 'jobs.view', 'jobs.manage',
    'documents.view', 'documents.manage', 'files.view', 'files.manage', 'notes.view', 'notes.manage', 'routes.view'],
  accounting: ['contacts.view', 'calendar.view', 'calendar.manage', 'jobs.view', 'documents.view', 'files.view', 'notes.view'],
  viewer: ['contacts.view', 'calendar.view', 'jobs.view', 'documents.view', 'files.view', 'notes.view'],
};

export const MOODS: { key: 'angry' | 'neutral' | 'positive'; emoji: string; label: string; tone: Tone }[] = [
  { key: 'positive', emoji: '🙂', label: 'Pozitif', tone: 'success' },
  { key: 'neutral', emoji: '😐', label: 'Nötr', tone: 'neutral' },
  { key: 'angry', emoji: '😠', label: 'Kızgın', tone: 'danger' },
];

export const CONTACT_KINDS: Record<'employee' | 'individual' | 'partner' | 'other', string> = {
  employee: 'Firma çalışanı', individual: 'Bireysel müşteri', partner: 'İş ortağı / referans', other: 'Diğer',
};

export const EVENT_KINDS: Record<'meeting' | 'call' | 'visit' | 'reminder' | 'deadline' | 'other', { label: string; color: string }> = {
  meeting: { label: 'Toplantı', color: '#4f46e5' },
  call: { label: 'Arama', color: '#0891b2' },
  visit: { label: 'Ziyaret', color: '#16a34a' },
  reminder: { label: 'Hatırlatıcı', color: '#d97706' },
  deadline: { label: 'Son tarih', color: '#dc2626' },
  other: { label: 'Diğer', color: '#64748b' },
};

export const REMIND_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'Tam zamanında' }, { value: 10, label: '10 dk önce' }, { value: 30, label: '30 dk önce' },
  { value: 60, label: '1 saat önce' }, { value: 180, label: '3 saat önce' }, { value: 1440, label: '1 gün önce' }, { value: 2880, label: '2 gün önce' },
];

export const DEFAULT_JOB_TYPES = ['DİİB', 'Yatırım Teşvik', 'Turquality', 'YYS (AEO)', 'Dahilde İşleme Kapatma', 'Danışmanlık', 'Diğer'];

/** "DİİB TAKİP LİSTESİ – REV" Excel sütunları (FİRMA hariç) */
export const DIIB_FIELDS = [
  'Belge No', 'Durum', 'Durum Detay', 'Belge Tarihi', 'Süre Sonu', 'Ürün ismi', 'NOTLARIM', 'YAPILACAK İŞ ve GÖREVLENDİRME', 'ÖZEL ŞART',
  'YENİ EK SÜRE HAKKI (17.04.2026) (37/6)', 'SÜRE KAYDIRIMI', 'PERFORMANS', 'ATR-EUR-1 vb.', 'TİCARİ TANIM', 'KG/ADET UYUMU', 'ÖZEL ŞARTLAR', 'FİRMACA SIKÇA SORULAN SORULAR',
];
/** "Diğer işleri" Excel sütunları (FİRMA ve Hizmetin adı hariç) — DİİB dışındaki tüm hizmetlerde kullanılır */
export const OTHER_JOB_FIELDS = [
  'Durum', 'Durum Detay', 'Başlama Tarihi', 'Bitirilmesi gereken tarih', 'NOTLARIM', 'YAPILACAK İŞ ve GÖREVLENDİRME', 'İŞİ KİMİN SORUMLULUĞUNDA',
  'SON DURUM NEDİR?', 'FİRMACA SIKÇA SORULAN SORULAR', 'DİKKAT EDİLECEK HUSUSLAR',
];
/** "Diğer işleri" listesindeki hizmetler (iş türü olarak eklenir) */
export const OTHER_SERVICES = [
  'YYS (AEO)', 'İzinli Gönderici', 'YFR', 'OKSB', 'Sonradan Kontrol', 'Gümrük Danışmanlığı / Davası', 'Gümrük Müşavirliği', 'YGM', 'İhracat Teşvikleri',
  'Yatırım Teşvik', 'KOSGEB', 'Tarife Kontenjanı', 'Turquality', 'Yeşil Dönüşüm', 'Nihai Kullanım', 'Kalkınma Ajansı',
];
const DEFAULT_STEPS: Record<string, string[]> = {
  'DİİB': ['Evrak listesinin müşteriden alınması', 'Kapasite raporu kontrolü', 'Başvuru dosyasının hazırlanması', 'Bakanlığa başvuru', 'Belgenin teslim alınması'],
  'Yatırım Teşvik': ['Ön görüşme ve fizibilite', 'Makine-teçhizat listesi', 'E-TUYS başvurusu', 'Belge takibi'],
  'Turquality': ['Ön değerlendirme', 'Başvuru dosyası', 'Kurum ziyareti'],
  'YYS (AEO)': ['Ön değerlendirme', 'Öz değerlendirme anketi', 'Başvuru', 'Yerinde denetim'],
};
/** Türün varsayılan şablonu: DİİB kendi listesini, diğerleri "Diğer işleri" listesini kullanır */
export const defaultJobTemplate = (type: string): JobTemplate => ({
  fields: [...(isDiibType(type) ? DIIB_FIELDS : OTHER_JOB_FIELDS)],
  steps: [...(DEFAULT_STEPS[type] ?? [])],
});
const foldTxt = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const isDiibType = (type: string) => foldTxt(type) === 'diib';
/** Excel'deki hizmet adını mevcut iş türüyle eşleştirir ("YYS" → "YYS (AEO)", "Turquality " → "Turquality"). */
export function matchJobType(name: string, types: string[]): string | null {
  const f = foldTxt(name);
  if (!f) return null;
  return types.find((t) => foldTxt(t) === f) ?? types.find((t) => foldTxt(t).startsWith(`${f} `)) ?? types.find((t) => foldTxt(t).replace(/ /g, '') === f.replace(/ /g, '')) ?? null;
}
/** Şablondaki sütun işin ana alanına mı bağlı? (Belge/Başlama tarihi → başlangıç, Süre sonu → teslim, NOTLARIM → açıklama) */
export function fieldBinding(label: string): 'startDate' | 'dueDate' | 'description' | null {
  const f = foldTxt(label);
  if (/^(belge tarihi|baslama tarihi|baslangic tarihi)$/.test(f)) return 'startDate';
  if (/^(sure sonu|bitirilmesi gereken tarih|teslim tarihi)$/.test(f)) return 'dueDate';
  if (f === 'notlarim') return 'description';
  return null;
}
/** Var olan listeye yeni hizmetleri ve şablonları ekler (kullanıcının düzenlemeleri korunur). */
export function withJobTemplates(lists: { jobTypes: string[]; noteCategories: string[]; jobTemplates?: Record<string, JobTemplate> }) {
  const jobTypes = [...lists.jobTypes];
  for (const s of OTHER_SERVICES) if (!matchJobType(s, jobTypes)) jobTypes.splice(Math.max(0, jobTypes.length - 1), 0, s);
  const jobTemplates: Record<string, JobTemplate> = { ...(lists.jobTemplates ?? {}) };
  for (const t of jobTypes) if (!jobTemplates[t]) jobTemplates[t] = defaultJobTemplate(t);
  return { ...lists, jobTypes, jobTemplates };
}
export const DEFAULT_NOTE_CATEGORIES = ['Mevzuat', 'Yatırım Teşvik', 'DİİB', 'Gümrük İşlemleri', 'Toplantı Notu', 'Genel'];

export const JOB_STATUS: { key: 'new' | 'in_progress' | 'waiting' | 'done' | 'cancelled'; label: string; tone: Tone }[] = [
  { key: 'new', label: 'Yeni', tone: 'info' },
  { key: 'in_progress', label: 'Devam ediyor', tone: 'primary' },
  { key: 'waiting', label: 'Beklemede', tone: 'warning' },
  { key: 'done', label: 'Tamamlandı', tone: 'success' },
  { key: 'cancelled', label: 'İptal', tone: 'neutral' },
];

export const DOC_STATUS: Record<'draft' | 'sent' | 'accepted' | 'rejected' | 'signed' | 'cancelled' | 'expired', { label: string; tone: Tone }> = {
  draft: { label: 'Taslak', tone: 'neutral' },
  sent: { label: 'Gönderildi', tone: 'info' },
  accepted: { label: 'Kabul edildi', tone: 'success' },
  rejected: { label: 'Reddedildi', tone: 'danger' },
  signed: { label: 'İmzalandı', tone: 'success' },
  cancelled: { label: 'İptal', tone: 'neutral' },
  expired: { label: 'Süresi doldu', tone: 'warning' },
};

const BASE_ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: [...ALL_PERMISSIONS],
  manager: ALL_PERMISSIONS.filter((p) => !['users.manage', 'settings.manage'].includes(p)),
  sales: [
    'dashboard.view', 'customers.view', 'customers.create', 'customers.edit',
    'leads.view', 'leads.create', 'leads.edit', 'packages.view', 'payments.view', 'tasks.view', 'tasks.manage',
    ...NEW_MODULE_DEFAULTS.sales,
  ],
  accounting: [
    'dashboard.view', 'customers.view', 'payments.view', 'payments.edit', 'packages.view', 'reports.view',
    'export.data', 'tasks.view',
    ...NEW_MODULE_DEFAULTS.accounting,
  ],
  viewer: ['dashboard.view', 'customers.view', 'leads.view', 'packages.view', 'payments.view', 'tasks.view', ...NEW_MODULE_DEFAULTS.viewer],
};
/** Hazır yetki şablonları (kullanıcı eklerken onay kutularını hızlı doldurmak için) */
export const DEFAULT_ROLE_PERMISSIONS = Object.fromEntries(
  (Object.entries(BASE_ROLE_PERMISSIONS) as [Role, Permission[]][]).map(([r, l]) => [r, expandPermissions(l)]),
) as Record<Role, Permission[]>;

export const CYCLE_LABELS: Record<BillingCycle, string> = { monthly: 'Aylık', yearly: 'Yıllık' };

export const CUSTOMER_STATUS: Record<CustomerStatus, { label: string; tone: Tone }> = {
  active: { label: 'Aktif', tone: 'success' },
  passive: { label: 'Pasif', tone: 'neutral' },
  suspended: { label: 'Askıda', tone: 'warning' },
};

export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'purple';

export const LEAD_STAGES: { key: LeadStage; label: string; tone: Tone; probability: number }[] = [
  { key: 'new', label: 'Yeni', tone: 'info', probability: 10 },
  { key: 'contacted', label: 'İletişime Geçildi', tone: 'primary', probability: 25 },
  { key: 'proposal', label: 'Teklif Verildi', tone: 'purple', probability: 50 },
  { key: 'negotiation', label: 'Müzakere', tone: 'warning', probability: 75 },
  { key: 'won', label: 'Kazanıldı', tone: 'success', probability: 100 },
  { key: 'lost', label: 'Kaybedildi', tone: 'danger', probability: 0 },
];
export const STAGE_MAP = Object.fromEntries(LEAD_STAGES.map((s) => [s.key, s])) as Record<LeadStage, (typeof LEAD_STAGES)[number]>;

export const LEAD_SOURCES: Record<LeadSource, string> = {
  website: 'Web Sitesi', referral: 'Referans', phone: 'Telefon', fair: 'Fuar',
  linkedin: 'LinkedIn', email: 'E-posta', other: 'Diğer',
};

export const ACTIVITY_LABELS: Record<ActivityType, string> = {
  call: 'Telefon Görüşmesi', meeting: 'Toplantı', email: 'E-posta', note: 'Not', system: 'Sistem',
};

export const PRIORITY: Record<TaskPriority, { label: string; tone: Tone }> = {
  low: { label: 'Düşük', tone: 'neutral' },
  medium: { label: 'Orta', tone: 'warning' },
  high: { label: 'Yüksek', tone: 'danger' },
};

export const PAYMENT_METHODS = { transfer: 'Havale/EFT', card: 'Kredi Kartı', cash: 'Nakit', check: 'Çek' } as const;

/** Aday takip durumu (Excel "Durum" sütunu). Listede olmayan değerler de kabul edilir. */
export const LEAD_FOLLOW_STATUSES = ['Takipte', 'Pasif'];
/** Aday planlama (Excel "Planlama" sütunu). Serbest metin de girilebilir. */
export const LEAD_PLANNING = ['Aranacak', 'Ziyaret edilecek'];
export const LEAD_QUESTIONS: { key: LeadQuestionKey; label: string; short: string }[] = [
  { key: 'capacityReport', label: 'Kapasite raporu var mı?', short: 'Kapasite raporu' },
  { key: 'imports', label: 'İthalat yapıyor mu?', short: 'İthalat' },
  { key: 'exports', label: 'İhracat yapıyor mu?', short: 'İhracat' },
  { key: 'hasDiib', label: 'DİİB belgesi var mı?', short: 'DİİB belgesi' },
  { key: 'hasTurquality', label: 'Turquality var mı?', short: 'Turquality' },
  { key: 'ownIncentives', label: 'İhracat teşviklerini kendileri mi yapıyor?', short: 'Teşvikleri kendisi yapıyor' },
  { key: 'hasBroker', label: 'Gümrük müşavirleri var mı?', short: 'Gümrük müşaviri var' },
];

/** Tahsilatın yattığı hesaplar (Excel "Ödenen hesap"). Yeni hesaplar serbestçe eklenebilir. */
export const BANK_ACCOUNTS = ['Kuveyt Türk', 'Halkbank'];
/** e-Fatura senaryoları (Excel "Senaryo") */
export const INVOICE_SCENARIOS = ['TEMELFATURA', 'TICARIFATURA', 'EARSIVFATURA', 'IHRACAT', 'KAMU'];
