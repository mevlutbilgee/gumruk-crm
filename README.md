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
- Aynı bilgilerle kayıt + ilgilendiği paketler ve teklif indirimi
- Satış hunisi: Yeni → İletişim → Teklif → Müzakere → Kazanıldı / Kaybedildi
- Sürükle-bırak **Kanban panosu** ve liste görünümü, kazanma olasılığı, ağırlıklı huni değeri
- Tek tıkla **müşteriye dönüştürme** (paketler aboneliğe, geçmiş aktiviteler müşteri kartına taşınır)

**Toplu ekleme & içe aktarma** (müşteriler, potansiyel müşteriler ve hizmet paketleri için ayrı ayrı)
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

**Ödemeler & bildirimler**
- Abonelik periyoduna göre **otomatik ödeme planı** (12 ay ileri)
- Yaklaşan / gecikmiş / ödenen sekmeleri, tahsilat kaydı (yöntem, tarih, fatura no), geri alma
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
- Global arama (⌘K / Ctrl+K), denetim kaydı (audit log), açık/koyu tema, mobil uyumlu arayüz, JSON yedek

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
workers/payment-reminder/           Cloudflare Worker (cron) — ödeme özet e-postası (Resend)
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
