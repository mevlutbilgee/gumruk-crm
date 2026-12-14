import { CITIES } from './constants';
import { TR_FIRST_NAMES } from './trNames';

// Kartvizit okuma: görüntüden yazı tanıma (Tesseract, tarayıcıda çalışır; Türkçe+İngilizce),
// kartta QR kod varsa onu da çözer, ve sonuçtan ad, ünvan, firma, telefon, e-posta, web, adres çıkarır.
// İlk kullanımda dil verisi (~10 MB) indirilir, sonra tarayıcı önbelleğinden gelir.
//
// Fotoğrafta kart genelde küçük kalır ve arka plan (masa, kumaş) harf sanılır. Bu yüzden:
//  1) İlk okumada yüksek güvenli kelimelerin konumundan kartın sınırı bulunur,
//  2) o bölge kırpılıp büyütülür, griye çevrilip kontrastı artırılır ve yeniden okunur,
//  3) düşük güvenli (doku kaynaklı) kelimeler atılır.

export interface ParsedCard {
  fullName: string;
  title: string;
  company: string;
  phone: string;
  phone2: string;
  email: string;
  website: string;
  address: string;
}

export interface CardScan {
  /** Temizlenmiş, güvenilir satırlar (ayrıştırmada kullanılır) */
  text: string;
  /** Tanıma motorunun ham çıktısı (kontrol için) */
  raw: string;
  /** Kartta bulunan QR kod içerikleri */
  qr: string[];
}

type Progress = (p: number, label: string) => void;

interface OcrWord { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }
interface OcrLine { words: OcrWord[] }

const ALNUM = /[0-9A-Za-zÇĞİÖŞÜçğıöşü]/g;
const alnumCount = (s: string) => (s.match(ALNUM) ?? []).length;

async function toBitmap(blob: Blob): Promise<ImageBitmap> {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { return createImageBitmap(blob); }
}

/** Görüntünün bir bölgesini ölçekleyip griye çevirerek kontrastı artırır. */
function render(img: ImageBitmap, box: { x: number; y: number; w: number; h: number }, targetW: number, enhance: boolean): HTMLCanvasElement {
  const scale = Math.max(0.25, Math.min(4, targetW / box.w));
  const c = document.createElement('canvas');
  c.width = Math.round(box.w * scale); c.height = Math.round(box.h * scale);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
  if (enhance) {
    const d = g.getImageData(0, 0, c.width, c.height); const p = d.data;
    // Gri tonlama + histogram germe (%2 – %98)
    const hist = new Uint32Array(256);
    for (let i = 0; i < p.length; i += 4) { const v = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000 | 0; p[i] = v; hist[v]++; }
    const total = p.length / 4; let lo = 0; let hi = 255; let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * 0.02) { lo = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * 0.02) { hi = v; break; } }
    const range = Math.max(1, hi - lo);
    for (let i = 0; i < p.length; i += 4) { const v = Math.max(0, Math.min(255, ((p[i] - lo) * 255) / range)); p[i] = p[i + 1] = p[i + 2] = v; }
    g.putImageData(d, 0, 0);
  }
  return c;
}

/** Güvenilir kelimelerden satır metni üretir; doku kaynaklı kısa/anlamsız parçaları atar. */
function cleanLines(lines: OcrLine[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    const kept = l.words.filter((w) => {
      const t = w.text.trim();
      if (!alnumCount(t)) return false;                              // sadece işaret
      if (/[@]|\d{3}|\.(com|net|org|tr)\b/i.test(t)) return w.confidence >= 30; // e-posta / telefon / web: kurallarla ayrıca düzeltilir
      if (alnumCount(t) <= 2) return w.confidence >= 80;             // kısa parçalar çoğunlukla gürültü
      // Kalın/büyük punto isimler düşük puan alabilir: 4+ harfli, yalnız harften oluşan kelimeye tolerans
      if (/^[\p{L}]{4,}[.,]?$/u.test(t)) return w.confidence >= 35;
      return w.confidence >= 55;
    }).map((w) => w.text.trim());
    const s = kept.join(' ').replace(/\s{2,}/g, ' ').trim();
    if (alnumCount(s) >= 3) out.push(s);
  }
  return out;
}

async function decodeQr(sources: (ImageBitmap | HTMLCanvasElement)[]): Promise<string[]> {
  const found = new Set<string>();
  const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (s: ImageBitmapSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
  for (const src of sources) {
    if (BD) {
      try { (await new BD({ formats: ['qr_code'] }).detect(src)).forEach((r) => r.rawValue && found.add(r.rawValue)); } catch { /* desteklenmiyor */ }
    }
    if (!found.size) {
      try {
        const { default: jsQR } = await import('jsqr');
        const w = src.width; const h = src.height;
        const scale = Math.min(1, 1600 / Math.max(w, h));
        const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(h * scale);
        const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(src, 0, 0, c.width, c.height);
        const d = g.getImageData(0, 0, c.width, c.height);
        const r = jsQR(d.data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
        if (r?.data) found.add(r.data);
      } catch { /* yoksay */ }
    }
    if (found.size) break;
  }
  return [...found];
}

export async function recognizeCard(images: Blob[], onProgress?: Progress): Promise<CardScan> {
  const { createWorker } = await import('tesseract.js');
  onProgress?.(0.02, 'Yazı tanıma hazırlanıyor…');
  let phase = 0; const phases = images.length * 2;
  const worker = await createWorker(['tur', 'eng'], 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress?.(0.3 + ((phase + m.progress) / phases) * 0.65, phase % 2 === 0 ? 'Kart aranıyor…' : 'Kartvizit okunuyor…');
      else if (/load|initializ/i.test(m.status)) onProgress?.(0.05 + m.progress * 0.25, 'Dil verisi yükleniyor (ilk seferde biraz sürebilir)…');
    },
  });
  try {
    const texts: string[] = []; const raws: string[] = []; const qrSources: (ImageBitmap | HTMLCanvasElement)[] = [];
    for (const blob of images) {
      const img = await toBitmap(blob);
      qrSources.push(img);
      // 1. geçiş: tüm görüntü (makul boyutta)
      const full = { x: 0, y: 0, w: img.width, h: img.height };
      const w1 = Math.min(2000, Math.max(1400, img.width));
      const r1 = await worker.recognize(render(img, full, w1, false));
      phase++;
      const words = ((r1.data as unknown as { words?: OcrWord[] }).words ?? []).filter((w) => w.confidence >= 70 && alnumCount(w.text) >= 2);
      const k = Math.max(0.25, Math.min(4, w1 / img.width)); // render() ile aynı ölçek
      let box = full;
      if (words.length >= 3) {
        let x0 = Infinity; let y0 = Infinity; let x1 = 0; let y1 = 0;
        words.forEach((w) => { x0 = Math.min(x0, w.bbox.x0); y0 = Math.min(y0, w.bbox.y0); x1 = Math.max(x1, w.bbox.x1); y1 = Math.max(y1, w.bbox.y1); });
        x0 /= k; y0 /= k; x1 /= k; y1 /= k;
        const mw = (x1 - x0) * 0.15; const mh = (y1 - y0) * 0.3;
        const bx = Math.max(0, x0 - mw); const by = Math.max(0, y0 - mh);
        box = { x: bx, y: by, w: Math.min(img.width, x1 + mw) - bx, h: Math.min(img.height, y1 + mh) - by };
      }
      // 2. geçiş: kart bölgesi büyütülmüş ve netleştirilmiş
      const crop = render(img, box, 2400, true);
      qrSources.push(crop);
      const r2 = await worker.recognize(crop);
      phase++;
      const lines = (r2.data as unknown as { lines?: OcrLine[] }).lines ?? [];
      texts.push(cleanLines(lines).join('\n'));
      raws.push(r2.data.text);
    }
    onProgress?.(0.97, 'QR kod aranıyor…');
    const qr = await decodeQr(qrSources);
    return { text: texts.join('\n'), raw: raws.join('\n'), qr };
  } finally {
    await worker.terminate();
  }
}

// ---------------------------------------------------------------------------
// Ayrıştırma
// ---------------------------------------------------------------------------
const low = (l: string) => l.toLocaleLowerCase('tr-TR');
/** Küçük harf + Türkçe karakterleri sadeleştirir: OCR "BAŞKAN"ı "BASKAN" okusa da eşleşsin. */
const fold = (l: string) => low(l).replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/\u0307/g, '').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u');
// Not: aşağıdaki kurallar fold() uygulanmış satırda çalışır
const TITLE_WORDS_RE = /(mudur|uzman|sorumlu|yonetici|direktor|baskan|koordinator|temsilci|danisman|muhendis|musavir\b|smmm|ymm|cpa\b|avukat|asistan|\bsef\b|sahibi|kurucu|ortak\b|manager|director|\bceo\b|\bcfo\b|\bcoo\b|\bcto\b|founder|owner|specialist|engineer|executive|consultant|sales|satis|ihracat|ithalat|dis ticaret|muhasebe)/;
const STRONG_CO = /(a\.\s?s\.?|\ba\.?s\b|\bltd|\bsti\b|limited|\binc\.?(\s|$)|\bllc\b|gmbh|holding|\bcorp|\bco\.(\s|$)|sirketi)/;
const COMPANY_WORDS = /(\bsan\.|\btic\.|sanayi|ticaret|group|grup|lojistik|gumruk|musavirlik|kimya|tekstil|gida|otomotiv|makina|makine|enerji|yapi|insaat|ambalaj|elektronik|medikal|teknoloji|tarim|mobilya)/;
const ADDRESS_WORDS = /(mah\.?|mahallesi|\bmh\.?(\s|$)|cad\.?|caddesi|\bcd\.|sok\.?|sokak|\bsk\.?(\s|$)|bulv|bulvari|blv|no\s*[:.]|kat\s*[:.]|\bd\s*[:.]\s*\d|osb|organize|plaza|apt|posta kodu|\b\d{5}\b)/;
const CITY_SET = new Set(CITIES.map(fold));
/** Satırda il adı geçiyor mu? ("Bayraklı / İZMİR", "Çiğli İzmir") */
const hasCity = (l: string) => fold(l).split(/[\s/,.-]+/).some((w) => CITY_SET.has(w));
const FREE_MAIL = /gmail|hotmail|outlook|yahoo|yandex|icloud|live\.|msn\./i;

/** Baş harfleri büyütür. Satırda Türkçe harf yoksa (OCR noktaları düşürmüş olabilir) "I" → "ı" yapılmaz. */
const titleCase = (s: string) => {
  const tr = /[ÇĞİÖŞÜçğıöşü]/.test(s);
  return (tr ? s.toLocaleLowerCase('tr-TR') : s.toLowerCase()).replace(/(^|\s)(\S)/g, (_m, a: string, b: string) => a + (tr ? b.toLocaleUpperCase('tr-TR') : b.toUpperCase()));
};
const ascii = (s: string) => low(s).replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z0-9]/g, '');

function lev(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const similar = (a: string, b: string) => (a && b ? 1 - lev(a, b) / Math.max(a.length, b.length) : 0);

function normPhone(raw: string): string {
  let d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('+90')) d = '0' + d.slice(3);
  else if (d.startsWith('90') && d.length === 12) d = '0' + d.slice(2);
  else if (d.length === 10 && /^[2-5]/.test(d)) d = '0' + d;
  if (/^0\d{10}$/.test(d)) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
  return raw.trim();
}

/** Bozuk okunan alan adı sonunu düzeltir (".com.t" → ".com.tr"). */
const fixDomain = (d: string) => d.toLowerCase().replace(/\.com\.t$/, '.com.tr').replace(/\.(net|org|gov|edu|bel)\.t$/, '.$1.tr').replace(/\.c0m/, '.com').replace(/[.,]+$/, '');

/**
 * "@" işareti okunamamış e-postayı onarır: "obdullohgbasismusavirlik.com.t" → kişinin adı + "@" + alan adı.
 * Kullanıcı kayıttan önce kontrol eder; emin olunamazsa boş bırakılır.
 */
function repairEmail(token: string, nameParts: string[]): string {
  const m = token.toLowerCase().match(/^([a-z0-9._-]{3,})\.(com|net|org|biz|info|com\.tr|com\.t|net\.tr|org\.tr|gov\.tr|av\.tr|bel\.tr|tr)$/);
  if (!m) return '';
  const body = m[1]; const tld = m[2];
  let best = { score: 0, local: '', domain: '' };
  for (let i = 2; i < body.length - 3; i++) {
    if (!'@©®gqao'.includes(body[i])) continue;
    const prefix = body.slice(0, i); const domain = body.slice(i + 1);
    if (!/^[a-z0-9-]{3,}$/.test(domain)) continue;
    for (const cand of [...nameParts, ...nameParts.slice(0, 2).length === 2 ? [nameParts[0] + '.' + nameParts[1], nameParts[0][0] + nameParts[1], nameParts[0] + nameParts[1]] : [], 'info']) {
      const s = similar(prefix.replace(/[^a-z0-9.]/g, ''), cand);
      if (s > best.score) best = { score: s, local: cand, domain };
    }
  }
  return best.score >= 0.6 ? `${best.local}@${fixDomain(`${best.domain}.${tld}`)}` : '';
}

/** QR kod içeriğini (vCard, MECARD veya bağlantı) karta çevirir. */
export function parseQr(data: string): Partial<ParsedCard> {
  const out: Partial<ParsedCard> = {};
  const unfold = data.replace(/\r?\n[ \t]/g, '');
  if (/BEGIN:VCARD/i.test(unfold)) {
    const get = (k: string) => unfold.split(/\r?\n/).filter((l) => new RegExp(`^${k}[;:]`, 'i').test(l)).map((l) => ({ head: l.slice(0, l.indexOf(':')), val: l.slice(l.indexOf(':') + 1).trim() }));
    const fn = get('FN')[0]?.val; const n = get('N')[0]?.val.split(';');
    out.fullName = fn || (n ? `${n[1] ?? ''} ${n[0] ?? ''}`.trim() : '');
    out.company = get('ORG')[0]?.val.replace(/;/g, ' ').trim();
    out.title = get('TITLE')[0]?.val;
    const tels = get('TEL');
    const cell = tels.find((t) => /cell|mobile/i.test(t.head)) ?? tels[0];
    if (cell) out.phone = normPhone(cell.val);
    const other = tels.find((t) => t !== cell); if (other) out.phone2 = normPhone(other.val);
    out.email = get('EMAIL')[0]?.val.toLowerCase();
    out.website = get('URL')[0]?.val.replace(/^https?:\/\//i, '').replace(/\/$/, '');
    const adr = get('ADR')[0]?.val.split(';').filter(Boolean).join(', ');
    if (adr) out.address = adr;
  } else if (/^MECARD:/i.test(unfold)) {
    const field = (k: string) => unfold.match(new RegExp(`[:;]${k}:([^;]*)`, 'i'))?.[1];
    const n = field('N')?.split(',');
    out.fullName = n ? `${n[1] ?? ''} ${n[0] ?? ''}`.trim() : '';
    out.phone = field('TEL') ? normPhone(field('TEL')!) : undefined;
    out.email = field('EMAIL')?.toLowerCase();
    out.website = field('URL')?.replace(/^https?:\/\//i, '');
    out.address = field('ADR');
    out.company = field('ORG');
  } else if (/^mailto:/i.test(unfold)) out.email = unfold.slice(7).split('?')[0];
  else if (/^tel:/i.test(unfold)) out.phone = normPhone(unfold.slice(4));
  else if (/^(https?:\/\/|www\.)/i.test(unfold) && !/linkedin|instagram|facebook|wa\.me|whatsapp/i.test(unfold)) out.website = unfold.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as Partial<ParsedCard>;
}

/** Satırı kelimelere ayırır, harf içermeyen parçaları atar; büyük harfli satırdaki küçük harfli gürültüyü ("pelle") ayıklar. */
function cleanWords(l: string): string[] {
  let w = l.split(/\s+/).map((x) => x.replace(/^[^\p{L}\d]+|[^\p{L}\d.]+$/gu, '')).filter((x) => /\p{L}/u.test(x));
  const caps = w.filter((x) => x.replace(/[^\p{L}]/gu, '').length >= 2 && x === x.toLocaleUpperCase('tr-TR')).length;
  if (w.length >= 2 && caps >= Math.ceil(w.length / 2)) w = w.filter((x) => x !== x.toLocaleLowerCase('tr-TR'));
  return w;
}

const NAME_DICT = TR_FIRST_NAMES.map((n) => ({ n, a: ascii(n) }));
const NAME_SET = new Set(NAME_DICT.map((x) => x.a));
/** Bozuk okunmuş ilk adı sözlükten düzeltir; emin değilse null döner. */
function dictName(word: string, min = 0.75): string | null {
  const a = ascii(word);
  if (a.length < 3) return null;
  const exact = NAME_DICT.find((x) => x.a === a);
  if (exact) return exact.n;
  const hit = NAME_DICT.map((x) => ({ n: x.n, s: similar(a, x.a) })).sort((p, q) => q.s - p.s)[0];
  return hit && hit.s >= min ? hit.n : null;
}

/** E-postanın kullanıcı adı, kartın üstündeki ada çok benziyorsa OCR hatasıdır: "abdulioh@…" → "abdullah@…" */
function fixEmailLocal(email: string, fullName: string): string {
  if (!email) return email;
  const [local, domain] = email.split('@');
  const names = fullName.split(/\s+/).map(ascii).filter((x) => x.length >= 2);
  if (!names.length) return email;
  const parts = local.split(/([._-])/);
  const fixed = parts.map((p) => {
    if (p.length < 3 || /[._-]/.test(p)) return p;
    const hit = names.map((n) => ({ n, s: similar(p, n) })).sort((a, b) => b.s - a.s)[0];
    return hit && hit.s >= 0.6 && hit.s < 1 ? hit.n : p;
  }).join('');
  return `${fixed}@${domain}`;
}

const SECTOR_TR: Record<string, string> = { musavirlik: 'Müşavirlik', gumruk: 'Gümrük', lojistik: 'Lojistik', tekstil: 'Tekstil', kimya: 'Kimya', insaat: 'İnşaat', gida: 'Gıda', makine: 'Makine', makina: 'Makina', enerji: 'Enerji', danismanlik: 'Danışmanlık', hukuk: 'Hukuk', teknoloji: 'Teknoloji', yapi: 'Yapı', otomotiv: 'Otomotiv', mobilya: 'Mobilya', ambalaj: 'Ambalaj', medikal: 'Medikal', tarim: 'Tarım' };
const GENERIC_CO = new Set(['mali', 'musavirlik', 'serbest', 'muhasebe', 'gumruk', 'lojistik', 'dis', 'ticaret', 'danismanlik', 'hukuk', 'burosu', 've', 'san', 'tic', 'sanayi', 'a.s', 'as', 'ltd', 'sti', 'limited', 'sirketi', 'ith', 'ihr', 'ithalat', 'ihracat']);

/**
 * Logodaki marka adı (ör. "basis") yazı olarak okunamaz; kartta yalnızca "MALİ MÜŞAVİRLİK A.Ş." kalır.
 * Firma adı tamamen genel kelimelerden oluşuyorsa marka alan adından tamamlanır:
 * basismusavirlik.com.tr + "MALİ MÜŞAVİRLİK A.Ş." → "Basis Mali Müşavirlik A.Ş.".
 * Firma hiç okunamadıysa alan adından türetilir: "Basis Müşavirlik".
 */
function withBrand(company: string, domain: string): string {
  const d = domain.toLowerCase().replace(/^www\./, '').split('.')[0];
  if (!d || FREE_MAIL.test(domain)) return company;
  const sector = Object.keys(SECTOR_TR).find((k) => d.endsWith(k) && d.length > k.length + 2);
  const brand = sector ? d.slice(0, -sector.length) : d;
  const words = fold(company).replace(/[^a-z.\s]/g, ' ').split(/\s+/).map((x) => x.replace(/\.$/, '')).filter(Boolean);
  if (!company.trim()) return sector ? `${titleCase(brand)} ${SECTOR_TR[sector]}` : titleCase(d);
  if (brand.length >= 3 && words.length && words.every((x) => GENERIC_CO.has(x)) && !fold(company).includes(brand)) {
    const pretty = company.split(/\s+/).map((x) => (/^[A-ZÇĞİÖŞÜ]{3,}$/.test(x.replace(/[^\p{L}]/gu, '')) && !/^(A\.?Ş|LTD|ŞTİ|STI)/i.test(x) ? titleCase(x) : x)).join(' ');
    return `${titleCase(brand)} ${pretty}`;
  }
  // Firma alanı alan adından türetilmiş tek kelimeyse ("Basismusavirlik") okunaklı hale getir
  if (sector && fold(company).replace(/\s/g, '') === d) return `${titleCase(brand)} ${SECTOR_TR[sector]}`;
  return company;
}

/** Tarama sonucunu (yazı + QR) birleştirir; QR'daki bilgiler daha güvenilir olduğu için önceliklidir. */
export function parseCardScan(scan: CardScan): ParsedCard {
  const fromText = parseCardText(scan.text, scan.raw);
  const fromQr = scan.qr.reduce<Partial<ParsedCard>>((a, q) => ({ ...a, ...parseQr(q) }), {});
  const out = { ...fromText, ...fromQr };
  // E-postanın alan adı web adresine çok benziyorsa (OCR hatası) web adresindekini kullan
  const site = out.website.replace(/^www\./, '').split('/')[0].toLowerCase();
  if (out.email && site && !fromQr.email) {
    const dom = out.email.split('@')[1];
    if (dom !== site && similar(dom, site) >= 0.75) out.email = `${out.email.split('@')[0]}@${site}`;
  }
  out.email = fixEmailLocal(out.email, out.fullName);
  out.company = withBrand(out.company, site || out.email.split('@')[1] || '');
  return out;
}

export function parseCardText(text: string, raw = text): ParsedCard {
  const lines = text.split('\n').map((l) => l.replace(/[|_•·«»“”"]+/g, ' ').replace(/\s{2,}/g, ' ').trim()).filter((l) => alnumCount(l) >= 2);
  const used = new Set<number>();
  const out: ParsedCard = { fullName: '', title: '', company: '', phone: '', phone2: '', email: '', website: '', address: '' };

  const emailRe = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
  const webRe = /\b((https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|com\.tr|net\.tr|org\.tr|gov\.tr|tr|biz|info|io|co)(\/\S*)?)\b/i;
  const phoneRe = /(\+?\s?9?0?\s?\(?0?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2})/g;

  lines.forEach((l, i) => {
    const em = l.match(emailRe);
    if (em && !out.email) { out.email = em[0].toLowerCase().replace(/\.com\.t$/, '.com.tr'); used.add(i); }
    const phones = [...l.matchAll(phoneRe)].map((m) => m[1]).filter((p) => p.replace(/\D/g, '').length >= 10);
    if (phones.length) {
      for (const p of phones) {
        const n = normPhone(p);
        // "Gsm/Cep/M" geçen satır veya 05 ile başlayan numara cep telefonu sayılır
        const mobile = /gsm|cep|mob|m\s*[:.]/i.test(l) || /^05/.test(n);
        if (mobile && !out.phone) out.phone = n;
        else if (!out.phone2 && n !== out.phone) out.phone2 = n;
        else if (!out.phone) out.phone = n;
      }
      used.add(i);
    }
    if (!em) {
      const w = l.match(webRe);
      if (w && !out.website && !/@/.test(l) && /^(https?:\/\/|www\.)/i.test(w[1])) { out.website = w[1].replace(/^https?:\/\//i, '').toLowerCase(); if (l.length - w[0].length < 6) used.add(i); }
    }
  });
  // Ham metinde de telefon ara (güven filtresine takılmış olabilir)
  if (!out.phone) { const p = [...raw.matchAll(phoneRe)].map((m) => m[1]).find((x) => x.replace(/\D/g, '').length >= 10); if (p) out.phone = normPhone(p); }
  if (!out.phone && out.phone2) { out.phone = out.phone2; out.phone2 = ''; }

  const isTitle = (l: string) => TITLE_WORDS_RE.test(fold(l)) && !STRONG_CO.test(fold(l));
  // Adres: adres kelimeleri geçen satırlar (birden fazla olabilir; şehir satırı dahil)
  const addr: string[] = [];
  lines.forEach((l, i) => {
    if (used.has(i) || !(ADDRESS_WORDS.test(fold(l)) || (hasCity(l) && l.length < 40)) || isTitle(l) || STRONG_CO.test(fold(l))) return;
    // Baştaki anlamsız kısa parçaları at ("Ola Bayraklı İZMİR" → "Bayraklı İZMİR")
    const t = l.split(/\s+/);
    while (t.length > 2 && t[0].replace(/[^\p{L}\d]/gu, '').length <= 3 && !/\d/.test(t[0]) && !/^(mh|mah|sk|sok|cd|cad|no|osb|d|kat|blv)\b/i.test(fold(t[0]))) t.shift();
    addr.push(t.join(' ')); used.add(i);
  });
  out.address = addr.join(', ').replace(/\s*,\s*,/g, ',');

  // Firma: önce kesin işaretliler (A.Ş., Ltd. Şti.…), sonra sektör kelimesi geçen ama ünvan olmayan satır
  let ci = lines.findIndex((l, i) => !used.has(i) && STRONG_CO.test(fold(l)) && !/@|\.com/i.test(l));
  if (ci < 0) ci = lines.findIndex((l, i) => !used.has(i) && COMPANY_WORDS.test(fold(l)) && !isTitle(l) && !/@|\.com/i.test(l));
  if (ci >= 0) { out.company = cleanWords(lines[ci]).join(' ') || lines[ci]; used.add(ci); }

  // Ünvan (art arda gelen ünvan satırları birleştirilir: "Yönetim Kurulu Başkanı · SMMM / CPA")
  const ti = lines.findIndex((l, i) => !used.has(i) && isTitle(l) && l.length < 70);
  if (ti >= 0) {
    // Baştaki/sondaki gürültüyü ayıkla ("3 YÖNETİM KURULU BAŞKANI pelle")
    const w = cleanWords(lines[ti]);
    while (w.length > 1 && !TITLE_WORDS_RE.test(fold(w[0])) && !TITLE_WORDS_RE.test(fold(`${w[0]} ${w[1]}`)) && w[0].length <= 3) w.shift();
    while (w.length > 1 && !TITLE_WORDS_RE.test(fold(w[w.length - 1])) && w[w.length - 1].length <= 3) w.pop();
    const parts = [w.join(' ')]; used.add(ti);
    const nx = ti + 1;
    if (nx < lines.length && !used.has(nx) && isTitle(lines[nx]) && lines[nx].length < 40) {
      // İkinci satırdan yalnızca ünvan kelimeleri alınır ("ONS SMMM / CPA" → "SMMM / CPA")
      const extra = cleanWords(lines[nx]).filter((x) => TITLE_WORDS_RE.test(fold(x)));
      if (extra.length) parts.push(extra.join(' / '));
      used.add(nx);
    }
    out.title = parts.map((p) => (p === p.toLocaleUpperCase('tr-TR') && p.length > 6 && !/\//.test(p) ? titleCase(p) : p)).join(' · ');
  }

  // Ad soyad: 2-4 kelimelik, harf ağırlıklı satır. Satıra karışan işaret/kısa parçalar temizlenip
  // adaylar puanlanır: ünvanın hemen üstünde olması ve e-postadaki adla benzerliği öne çıkarır.
  const emailLocal = out.email ? out.email.split('@')[0] : (`${text}\n${raw}`.match(/\b([a-z0-9._-]{4,})[g@©q][a-z0-9-]{3,}\.(com|net|org)/i)?.[1] ?? '');
  const localParts = emailLocal.toLowerCase().split(/[._-]+/).filter((x) => x.length >= 3);
  let best = { score: -1, words: [] as string[], i: -1 };
  const consider = (l: string, i: number, fromRaw: boolean) => {
    if ((i >= 0 && used.has(i)) || /@|\d{3}|\.com/i.test(l)) return;
    const w = cleanWords(l);
    while (w.length > 2 && w[0].length <= 2) w.shift();
    while (w.length > 2 && w[w.length - 1].length <= 2) w.pop();
    if (w.length < 2 || w.length > 4 || w.some((x) => x.length < 2 || /\d/.test(x))) return;
    const j = w.join(' ');
    if (COMPANY_WORDS.test(fold(j)) || STRONG_CO.test(fold(j)) || isTitle(j) || hasCity(j) || ADDRESS_WORDS.test(fold(j))) return;
    let score = 1;
    if (!fromRaw && ti >= 0 && i === ti - 1) score += 3;
    // E-postadaki ad kelimelerden biriyle eşleşiyorsa isim o kelimeden başlar ("ANS Abdullah BAŞAR" → "Abdullah BAŞAR")
    let k = w.findIndex((x) => localParts.some((lp) => similar(ascii(x), lp) >= 0.6));
    if (k >= 0) score += 4;
    // Yaygın bir ilk adla başlıyorsa (sözlük) güçlü işaret
    const dk = w.findIndex((x) => NAME_SET.has(ascii(x)) || dictName(x, 0.8));
    if (dk >= 0) { score += 3; if (k < 0) k = dk; }
    if (k > 0 && w.length - k >= 2) w.splice(0, k);
    else if (k < 0 && w.length >= 3 && w[0].length <= 3 && w[0] === w[0].toLocaleUpperCase('tr-TR') && w[1] !== w[1].toLocaleUpperCase('tr-TR')) w.shift();
    if (w.every((x) => /^[A-ZÇĞİÖŞÜ]/.test(x))) score += 1;
    // Ham metinden gelen aday yalnızca güçlü işaret varsa kabul edilir (gürültüden isim uydurmasın)
    if (fromRaw && score < 4) return;
    // Kanıtsız, tamamı büyük harfli satır ("VOLAN SELMER") çoğunlukla dokudan gelen gürültüdür
    if (!fromRaw && score < 4 && !w.some((x) => /^[A-ZÇĞİÖŞÜ][a-zçğıöşü]{2,}$/.test(x))) return;
    if (score > best.score) best = { score, words: w, i };
  };
  lines.forEach((l, i) => consider(l, i, false));
  // Ham metindeki adaylar da yarışır (e-posta/sözlük kanıtı daha güçlüyse temiz metindeki zayıf adayı geçer)
  if (raw !== text) raw.split('\n').forEach((l) => consider(l.replace(/[|_•·«»“”"]+/g, ' ').replace(/\s{2,}/g, ' ').trim(), -2, true));
  if (best.i !== -1) {
    // Bozuk okunmuş ilk ad sözlükten düzeltilir ("Abdulioh" → "Abdullah")
    // Yalnızca e-postadaki ad sözlükteki ada okunan kelimeden daha çok benziyorsa (iki bağımsız kanıt)
    const d0 = NAME_SET.has(ascii(best.words[0])) ? null : dictName(best.words[0]);
    // ya da isim zaten düşük güvenli ham metinden geldiyse
    if (d0 && (best.i === -2 || localParts.some((lp) => similar(lp, ascii(d0)) > similar(lp, ascii(best.words[0]))))) best.words[0] = d0;
    // "Abdullah BAŞAR" → "Abdullah Başar"
    // İsimlerde Türkçe büyük/küçük harf kuralı kullanılır ("YILMAZ" → "Yılmaz")
    const trCase = (x: string) => x.toLocaleLowerCase('tr-TR').replace(/^./, (c) => c.toLocaleUpperCase('tr-TR'));
    out.fullName = best.words.map((w) => (w === w.toLocaleUpperCase('tr-TR') || w === w.toLocaleLowerCase('tr-TR') ? trCase(w) : w)).join(' ');
    if (best.i >= 0) used.add(best.i);
  }

  // İsim satırı hiç okunamadıysa e-postadaki addan öneri yap ("abdulioh@…" → "Abdullah"); kullanıcı kontrol eder
  if (!out.fullName && localParts.length) {
    const d = dictName(localParts[0]);
    if (d) out.fullName = d + (localParts[1] && localParts[1].length >= 3 ? ` ${titleCase(localParts[1])}` : '');
  }

  // E-posta okunamadıysa: "@" yerine harf okunmuş olabilir — ad soyadla eşleştirerek onar
  if (!out.email) {
    const nameParts = out.fullName ? out.fullName.split(/\s+/).map(ascii).filter((x) => x.length >= 2) : [];
    for (const tok of `${text}\n${raw}`.split(/\s+/)) {
      if (tok.includes('@')) { const e = tok.match(emailRe); if (e) { out.email = e[0].toLowerCase(); break; } }
      const rep = nameParts.length ? repairEmail(tok.replace(/[^\w.@-]/g, ''), nameParts) : '';
      if (rep) { out.email = rep; break; }
    }
  }
  out.email = fixEmailLocal(out.email, out.fullName);

  if (!out.company && out.email) {
    const dom = out.email.split('@')[1]?.split('.')[0];
    if (dom && !FREE_MAIL.test(out.email)) out.company = titleCase(dom);
  }
  if (!out.company) {
    const rest = lines.find((l, i) => !used.has(i) && !/@|\d|\.com/i.test(l) && cleanWords(l).some((x) => x.length >= 4));
    if (rest) out.company = cleanWords(rest).join(' ');
  }
  return out;
}
