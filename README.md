# GümrükCRM

**🔗 Canlı panel: https://mevlutbilgee.github.io/gumruk-crm/**

Gümrük müşavirliği / dış ticaret hizmeti veren firmalar için B2B CRM yönetim paneli.
React + TypeScript + Vite ile yazıldı; veritabanı olarak **Supabase**, barındırma ve
zamanlanmış e-postalar için **Cloudflare** (Pages + Workers Cron) hedeflenmiştir.

> Şu an **demo modunda** çalışır: tüm veriler hayalidir ve tarayıcının `localStorage`
> alanında tutulur. Supabase bağlantısı için aşağıdaki "Supabase'e geçiş" bölümüne bakın.

## Hızlı başlangıç

```bash
npm install
npm run dev        # http://localhost:5173
```

### Giriş

Giriş bilgileri repoda **yoktur**. Panele yalnızca yönetici (Murat Kahraman) girebilir;
şifresinin özeti (hash) git'e girmeyen `.env` dosyasında tutulur:

```bash
cp .env.example .env
npm run hash-password -- <admin-e-postası> <şifre>   # çıktıyı VITE_ADMIN_PASSWORD_HASH'e yazın
```

Diğer kullanıcıların başlangıçta şifresi yoktur; yönetici **Kullanıcılar** sayfasında anahtar
simgesinden şifre belirler. Şifreler düz metin olarak saklanmaz (e-posta ile tuzlanmış SHA-256).

> Not: Demo modu tarayıcıda çalıştığı için bu koruma, repoyu klonlayıp yerelde çalıştıran
> birinin kendi kopyasını değiştirmesini engellemez; gerçek sunucu tarafı güvenlik
> Supabase Auth + RLS ile sağlanır (aşağıya bakın).

Demo verisini sıfırlamak için: **Ayarlar → Veri → Sıfırla**.

## Özellikler

**Hizmetler** (Hizmet Paketleri sayfasında yönetilir; fiyatlar örnek değerdir)
- DİİB, YYS, İzinli Gönderici, YFR, OKSB, Sonradan Kontrol, Gümrük Danışmanlığı / Davası, Gümrük Müşavirliği, YGM,
  İhracat Teşvikleri, Yatırım Teşvik, KOSGEB, Tarife Kontenjanı, Turquality, Yeşil Dönüşüm, Nihai Kullanım, Kalkınma Ajansı
- Müşteri ve aday formlarında açılır **Hizmetler** bölümünden kutucuklarla **çoklu seçim**; her hizmet için periyot ve indirim
- Müşteri ve aday listelerinde **çoklu seçimli hizmet filtresi** (seçilenlerden herhangi birini alanlar)

**Müşteriler**
- Firma adı, vergi no/dairesi, sektör, yetkili, iletişim, şehir/ilçe/adres, başlangıç tarihi, durum, temsilci, etiket, not
- Birden çok **hizmet paketi (iş kalemi)**; her biri için **aylık / yıllık** periyot ve başlangıç tarihi
- Fiyatlar paket liste fiyatından gelir; müşteri kaydında satır bazında **indirim (% veya ₺)** girilir
- Aylık karşılık (MRR), yıllık toplam ve verilen indirim anlık hesaplanır
- Filtreler: arama, **iş kalemi**, **şehir**, **başlangıç tarih aralığı**, durum, periyot, temsilci (URL'de saklanır, paylaşılabilir)
- Sıralama, sayfalama, CSV dışa aktarma
- Müşteri kartı: paketler, ödeme planı, aktivite zaman çizelgesi, görevler

**Potansiyel müşteriler (hizmet almayan firmalar)**
- Alanlar firmanın "Potansiyel Müşteriler" Excel'iyle birebir: Müşteri ID, Firma Adı, İl, İlçe, **Durum** (Takipte /
  Pasif), **Planlama** (Aranacak / Ziyaret edilecek…), Sektör, İlgili Kişi, Ünvan, Referans kişi/kaynak, İlgilenilen
  Ürün/Hizmet Grubu, Son İletişim ve Son Görüşme tarihleri, Notlar, Telefon, E-posta
- **Ön değerlendirme** (Evet/Hayır): kapasite raporu, ithalat, ihracat, DİİB belgesi, Turquality, teşvikleri kendisi
  mi yapıyor, gümrük müşaviri var mı
- Listede Durum / Planlama filtreleri ve sütunları; CSV dışa aktarma aynı Excel düzeninde (tekrar içe aktarılabilir)
- İlgilendiği hizmetler ve teklif indirimi
- Satış hunisi: Yeni → İletişim → Teklif → Müzakere → Kazanıldı / Kaybedildi
- Sürükle-bırak **Kanban panosu** ve liste görünümü, kazanma olasılığı, ağırlıklı huni değeri
- Tek tıkla **müşteriye dönüştürme** (paketler aboneliğe, geçmiş aktiviteler müşteri kartına taşınır)

**Toplu ekleme & içe aktarma** (müşteriler, potansiyel müşteriler, hizmet paketleri, faturalar ve tahsilatlar için ayrı ayrı)
- **Toplu Ekle:** tablo doğrudan açılır; Excel / Google Sheets'ten kopyalanan satırlar **akıllı yapıştırma** ile
  tabloya dökülür. Başlık satırı da kopyalanırsa sütunlar adlarına göre otomatik eşleşir, başlıksız yapıştırmada
  tıklanan hücreden itibaren sırayla doldurulur. "Panodan yapıştır" butonu ve Enter / ok tuşlarıyla gezinme
- **İçe Aktar:** `.xlsx` veya `.csv` dosyası (; , sekme ayraçları, UTF-8 ve Windows-1254 kodlaması) →
  sütun eşleştirme (otomatik tanıma + elle düzeltme) → aynı tabloda kontrol → kaydet
- Her hücre anında doğrulanır (zorunlu alan, 81 il, paket ve sertifika kodları, tarih, e-posta, vergi no, indirim
  sınırları, temsilci); hatalı hücreler kırmızı, sorun listesine tıklayınca ilgili hücreye gidilir
- Sistemde zaten kayıtlı veya dosyada tekrar eden firmalar işaretlenir ("Mükerrerleri atla")
- **Şablon indirme:** Excel şablonunda açılır listeler (şehir, sektör, periyot, durum, kaynak, aşama), paket /
  sertifika kodlarının bulunduğu "Listeler" sayfası ve sütun açıklamaları; ayrıca CSV şablonu
- Müşteriler için ödeme planı otomatik oluşturulur, işlem denetim kaydına yazılır
- **Hizmet paketleri:** kod, ad, aylık / yıllık fiyat, açıklama, özellikler (; ile ayrılır), renk, durum. Sistemde
  kayıtlı bir paket kodu mevcut paketi günceller (boş hücreler mevcut değeri korur), yeni kod yeni paket oluşturur;
  fiyat değişikliği mevcut müşterilerin kayıtlı fiyatlarını etkilemez

**Sertifikalar** (Hizmetler & Analiz → Sertifikalar)
- YYS (AEO), Onaylanmış İhracatçı, İzinli Gönderici / Alıcı, DİİB, ISO 9001 / 14001 / 27001 / 22000, CE, TSE, Helal
- Müşteri ve aday formlarında seçilir, kartlarda rozet olarak görünür; müşteri listesinde sertifika filtresi
- Sertifika kartına tıklanınca o sertifikaya sahip firmalar tablo halinde listelenir (müşteri / aday ayrımı,
  arama, sıralama, CSV)

**Finans: faturalar, tahsilatlar, cari bakiye**
- **Faturalar:** e-Fatura portalının "Giden Faturalar" Excel'i (Alıcı Adı, Fatura Numarası, Fatura Tarihi, Oluşturma
  Tarihi, Senaryo, Tutar) doğrudan içe aktarılır veya akıllı yapıştırma ile toplu eklenir. Kayıtlı fatura numaraları
  mükerrer sayılır; numarasız satır **devir (açılış) bakiyesi** olarak işlenir; iade için eksi tutar
- **Tahsilatlar:** "firma ödemeleri takibi" Excel'i (Firma, Miktar, Ödeme tarihi, Ödenen hesap). Dosyada birden çok
  sayfa varsa doğru sayfa otomatik seçilir; banka adları tek biçime getirilir (Kuvettürk → Kuveyt Türk)
- **Firma eşleştirme:** unvanlar A.Ş., Ltd. Şti., San. ve Tic. gibi ekler yok sayılarak karşılaştırılır; kısaltmalar
  da tanınır ("İSBA" → "İSBA Tarım Ürünleri… A.Ş."). Eşleşmeyenler alıcı adıyla ayrı cari olur; "Müşteriye bağla" ile
  bağlanınca dosyalardaki yazımlar müşterinin diğer adlarına eklenir, sonraki aktarımlar otomatik eşleşir
- **Cari Bakiye:** alıcı bazında Fatura Toplamı, Ödeme Toplamı, Fark / Bakiye; **tarih itibariyle** hesap, borçlu /
  alacaklı / eşleşmemiş filtreleri, Excel'e aktarma ("cari bakiye takibi" düzeni)
- **Cari ekstre:** devir, fatura ve tahsilatlar tarih sırasıyla, yürüyen bakiye; Excel ekstre muhasebenin kullandığı
  "… CARİSİ – tarih itibariyle" düzeninde (solda faturalar, sağda yapılan ödemeler, TOPLAM ve BAKİYE formülleri).
  Müşteri kartında **Cari Hesap** sekmesi
- Faturalar ve Tahsilatlar listeleri: arama, tarih aralığı, senaryo / hesap filtreleri, hesap bazında toplamlar

**WhatsApp & Toplu E-posta**
- Müşteri ve aday kartlarında, listelerde telefonun yanında **WhatsApp** butonu: `https://wa.me/90…` sohbetini açar
  (metin eklenmez). Numara Türkiye biçimine çevrilir (0532… / 532… / +90…); tanınmayan numarada buton görünmez
- **Toplu E-posta** sayfası: müşteri veya potansiyel müşteri seçilir (durum, il, hizmet, cari bakiyesi olanlar
  filtreleri; Müşteriler/Adaylar listesindeki "E-posta" butonu filtrelenen kayıtları getirir). **Her alıcıya ayrı
  e-posta** gider — ortak alıcı, CC/BCC yok
- Metinde değişkenler: `{{firmaAdi}}`, `{{yetkili}}`, `{{unvan}}`, `{{il}}`, `{{hizmetler}}`, `{{temsilci}}`,
  `{{cariBakiye}}`, `{{gecikenTutar}}`, `{{sonrakiOdemeTarihi}}`, `{{bugun}}`, `{{sirketAdi}}`… (İngilizce yazımlar da
  çalışır: `{{customerName}}`, `{{contactName}}`). Boş olabilecek alana varsayılan: `{{yetkili|Yetkili}}`
- Kişi kişi önizleme, boş kalacak alan ve tanınmayan değişken uyarıları, şablon kaydetme, gönderim geçmişi; gönderim
  müşteri kartına aktivite olarak düşer. "Toplu bilgilendirme e-postası almak istemiyor" işaretli kayıtlar atlanır
- **Otomatik bildirimler:** ödeme hatırlatma (vadeden N gün önce), gecikmiş ödeme (N gün sonra), yeni fatura,
  aylık cari bakiye, hoş geldiniz. Her kural açılıp kapatılır, metni düzenlenir, "şu an kime gidecek" listesi görülür;
  aynı ödeme/fatura/ay için ikinci kez gönderilmez
- **Gerçek gönderim:** `VITE_MAIL_ENDPOINT` tanımlı değilse (demo) e-postalar simüle edilip E-posta Kayıtları'na
  yazılır. Tanımlıysa panel mesajları Worker'ın `POST /send` ucuna gönderir; Worker Supabase oturumunu ve
  `messages.send` yetkisini doğrulayıp Resend ile gönderir (alan adı doğrulaması ve SPF/DKIM gerekir)

**Ödeme planı & bildirimler**
- Abonelik periyoduna göre **otomatik ödeme planı** (12 ay ileri) — beklenen ödemeler
- Yaklaşan / gecikmiş / ödenen sekmeleri, tahsilat kaydı (yöntem, tarih, fatura no; istenirse cariye tahsilat olarak
  da işlenir), geri alma
- Admin'e **günlük, haftalık veya aylık** e-posta özeti: gönderim saati, kaç gün öncesi, geciken dahil mi, alıcı listesi
- E-posta önizleme, test gönderimi, e-posta kayıtları; üst bardaki bildirim zili

**Kullanıcılar & yetkiler**
- Kullanıcı ekleme, düzenleme, pasifleştirme, silme (müşterileri devredilir), şifre belirleme
- 5 rol: Admin, Müdür, Satış, Muhasebe, Görüntüleyici
- **Düzenlenebilir yetki matrisi** (20 izin); menü, buton ve sayfalar yetkiye göre gizlenir
- Son admin silinemez / pasifleştirilemez; kullanıcı kendini silemez

**Standart CRM özellikleri**
- Gösterge paneli: KPI'lar, nakit akışı grafiği, paket bazlı gelir, yaklaşan ödemeler, görevlerim, huni, son aktiviteler
- Görevler (öncelik, atama, ilgili kayıt, gecikmiş/bugün/bu hafta gruplaması)
- Aktivite kaydı (arama, toplantı, e-posta, not)
- Raporlar: aylık tahsilat, yeni müşteri, paket performansı, şehir/sektör dağılımı, kaynak dönüşümü, temsilci performansı
- Global arama (⌘K / Ctrl+K; firma, kişi, iş, teklif, not), denetim kaydı (audit log), açık/koyu tema, mobil uyumlu arayüz

**Kişiler, takvim ve ekip çalışması (v10)**
- **Kişiler:** firmalardan bağımsız kişi kartları; firma değiştirdiğinde iş geçmişi korunur
  (eski firma kapanır, yenisi açılır). Müşteri ve aday sayfalarında “Çalışanlar” sekmesi (şu anki ve eski çalışanlar).
- **Duygu durumu** (🙂 pozitif / 😐 nötr / 😠 kızgın), **LinkedIn / Instagram / Facebook** kısayolları,
  **konum** (Google Maps bağlantısı yapıştır veya “Buradayım”), ilçe ve adres alanları.
- **Takvim & hatırlatıcılar:** ay / hafta / ajanda görünümü; toplantı, ziyaret, arama, son tarih;
  yapılacaklar, iş adımları, ödeme vadeleri ve aktiviteler aynı takvimde. Ekip üyelerine atanır,
  zamanı gelince ekranda uyarı + tarayıcı bildirimi (10 dk / 1 saat ertele).
- **Yapılacaklar:** alt maddeler (kontrol listesi), hatırlatma saati, atanan kişi.
- **Sesle yazma:** not ve açıklama alanlarında mikrofon butonu (Chrome / Edge / Safari).
- **Dosyalar:** müşteri, aday, kişi, iş ve notlara dosya / fotoğraf ekleme (mobilde doğrudan kamera).
- **Teklif & sözleşme:** şablondan otomatik doldurulan teklif ve sözleşmeler (`{{firmaAdi}}`, `{{hizmetTablosu}}`…),
  hizmet paketlerinden fiyat tablosu, KDV/toplam, yazdır / PDF, e-postayla gönder, durum takibi
  (gönderildi, kabul, imzalandı…), geçmiş teklifler ve **tanıtım broşürleri** arşivi.
- **Kartvizitler:** telefonla fotoğrafını çek → yazılar otomatik okunur (Türkçe OCR, tarayıcıda çalışır) →
  tek tıkla kişi ve istenirse potansiyel müşteri olarak kaydedilir.
- **İş takibi (ERP):** DİİB, yatırım teşvik, Turquality vb. işler; sorumlu + ekip, adım adım görevlendirme,
  işe özel alanlar (belge no, süre bitişi…), liste ve pano görünümü, yorumlar, dosyalar.
- **Harita & rota:** ziyaret edilecek firmaları seç, en kısa sıraya diz, Google Haritalar'da yol tarifi aç,
  ziyaretleri takvime ekle.
- **Çalışma notları:** mevzuat, yatırım teşvik vb. konularda kategorili, aranabilir ekip notları.
- **Kullanıcıya özel yetkiler:** rol yetkilerinin üstüne kişi bazında modül aç/kapat.
- **Tam yedek:** tüm kayıtlar + dosyalar tek dosyada; yedekten geri yükleme.

## Canlıya alma: kahramanmurat.com/crm

Panel alan adının `/crm` yolunda çalışacak şekilde derlenir (`vite.config.ts` → `base: '/crm/'`).

1. `npm run build` → `dist/` klasörü oluşur.
2. `dist/` klasörünün **içindekileri** sunucudaki `public_html/crm/` klasörüne yükleyin
   (FTP / cPanel Dosya Yöneticisi). `.htaccess` dosyası da gelir (gizli dosya; FTP'de “gizli dosyaları göster”).
3. `.htaccess` Apache'de tüm alt sayfaları (`/crm/customers/…`) `index.html`'e yönlendirir;
   Nginx kullanılıyorsa: `location /crm/ { try_files $uri $uri/ /crm/index.html; }`.
4. Netlify / Cloudflare Pages için `public/_redirects` hazırdır.
5. E-posta Worker'ında `ALLOWED_ORIGIN` kahramanmurat.com için ayarlıdır.

> Veritabanı bağlanana kadar veriler her kullanıcının **kendi tarayıcısında** tutulur (demo modu);
> ekip arasında paylaşım için Supabase bağlantısı gerekir (aşağıya bakın).

## Proje yapısı

```
src/
  data/        types.ts (domain modeli), seed.ts (hayali veri), store.ts (depo + aksiyonlar), supabase.ts
  lib/         constants.ts (roller, yetkiler, sertifikalar), utils.ts (tarih/para/fiyat), digest.ts (e-posta şablonu),
               bulk.ts (içe aktarma: sütun tanımları, CSV/Excel okuma, doğrulama, şablonlar)
  components/  Layout, ui (Modal, Toast, Badge…), PackageLinesEditor, PaymentsTable, ActivityFeed, Task*
  pages/       Dashboard, Customers, CustomerForm/Detail, Leads, LeadForm/Detail, Payments, Packages,
               Tasks, Reports, Certificates, BulkImport, Users, Settings, Login
  styles/      global.css (token tabanlı tasarım sistemi, açık/koyu tema)
supabase/migrations/0001_init.sql   Tablolar, enum'lar, RLS politikaları, ödeme planı trigger'ı
supabase/migrations/0002_certificates.sql   Sertifika sütunları, GIN indeksleri, v_certificate_holders görünümü
supabase/migrations/0003_services.sql       17 hizmet çeşidi; eski 5 paket pasife alınır
supabase/migrations/0004_finance_leads.sql  Aday takip alanları, faturalar, tahsilatlar, müşteri diğer adları, bakiye görünümü
supabase/migrations/0005_messaging.sql      E-posta şablonları, toplu gönderimler, otomatik bildirim kuralları
supabase/migrations/0006_modules.sql        Kişiler, iş geçmişi, takvim, notlar, dosyalar (Storage), teklif/sözleşme,
                                            kartvizitler, iş takibi, kullanıcıya özel yetkiler, duygu/sosyal/konum
workers/payment-reminder/           Cloudflare Worker — cron ile ödeme özeti; POST /send ile toplu/otomatik e-posta (Resend)
```

## Supabase'e geçiş

1. Supabase projesi oluşturun, `supabase/migrations/` altındaki dosyaları sırayla çalıştırın
   (`supabase db push` veya SQL Editor).
2. `.env.example` → `.env` kopyalayın, `VITE_DATA_MODE=supabase` ve URL/anon key'i girin.
3. `src/data/store.ts` içindeki `actions` fonksiyonları aynı imzayla Supabase çağrılarına
   bağlanır (örnekler: `src/data/supabase.ts` → `fetchCustomers`, `upsertCustomer`).
   Oturum açma `supabase.auth.signInWithPassword`, kullanıcı daveti `auth.admin.inviteUserByEmail`
   (Edge Function / Worker üzerinden) ile yapılır.
4. Ödeme planı DB tarafında `generate_payment_schedule` trigger'ı ile üretilir; yetkiler
   `role_permissions` tablosu + RLS (`has_perm()`) ile sunucuda zorunlu tutulur.

## Cloudflare

**GitHub Pages:** `npm run deploy:pages` derleyip `gh-pages` dalına gönderir
(admin şifre özeti yerel `.env`'den alınır). Yayın adresi: https://mevlutbilgee.github.io/gumruk-crm/

**Panel (Cloudflare Pages):** Build komutu `npm run build`, çıktı klasörü `dist`. SPA yönlendirmesi
`public/_redirects` ile hazır. Ortam değişkenlerini (`VITE_ADMIN_PASSWORD_HASH` dahil) Pages ayarlarından girin.

**E-posta Worker'ı:**

```bash
cd workers/payment-reminder
npm install
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put RESEND_API_KEY
npx wrangler deploy
```

Worker her saat başı çalışır; panelden ayarlanan saat ve sıklık (günlük/haftalık/aylık)
eşleştiğinde özet e-postayı gönderir ve `email_log` tablosuna yazar.

## Komutlar

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` | Tip kontrolü + üretim derlemesi |
| `npm run preview` | Derlenmiş çıktıyı önizle |
| `npm run typecheck` | Yalnızca TypeScript kontrolü |
| `npm run hash-password -- <e-posta> <şifre>` | Admin şifre özeti üretir |
