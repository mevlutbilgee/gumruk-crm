// Kartvizit okuma: görüntüden yazı tanıma (Tesseract, tarayıcıda çalışır; Türkçe+İngilizce)
// ve tanınan metinden ad, ünvan, firma, telefon, e-posta, web, adres çıkarımı.
// İlk kullanımda dil verisi (~10 MB) indirilir, sonra tarayıcı önbelleğinden gelir.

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

export async function recognizeCard(images: Blob[], onProgress?: (p: number, label: string) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  onProgress?.(0.02, 'Yazı tanıma hazırlanıyor…');
  const worker = await createWorker(['tur', 'eng'], 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress?.(0.3 + m.progress * 0.7, 'Kartvizit okunuyor…');
      else if (/load|initializ/i.test(m.status)) onProgress?.(0.05 + m.progress * 0.25, 'Dil verisi yükleniyor (ilk seferde biraz sürebilir)…');
    },
  });
  try {
    const texts: string[] = [];
    for (const img of images) texts.push((await worker.recognize(img)).data.text);
    return texts.join('\n');
  } finally {
    await worker.terminate();
  }
}

const TITLE_WORDS_RE = /(müdür|müdürü|uzman|sorumlu|yönetici|direktör|başkan|koordinatör|temsilci|danışman|mühendis|müşavir|asistan|şef|sahibi|kurucu|ortak|manager|director|ceo|cfo|coo|cto|founder|owner|specialist|engineer|executive|consultant|sales|satış|ihracat|ithalat|dış ticaret|lojistik sorumlusu|muhasebe)/i;
// Not: eşleştirme Türkçe küçük harfe çevrilmiş satırda yapılır (İ/ı sorunları için)
const STRONG_CO = /(a\.\s?ş\.?|\ba\.?ş\b|\bltd|\bşti|limited|\binc\.?(\s|$)|\bllc\b|gmbh|holding|\bcorp|\bco\.(\s|$)|şirketi)/;
const COMPANY_WORDS = /(\bsan\.|\btic\.|sanayi|ticaret|group|grup|lojistik|gümrük|müşavirlik|kimya|tekstil|gıda|otomotiv|makina|makine|enerji|yapı|inşaat|ambalaj|elektronik|medikal|teknoloji|tarım|mobilya)/;
const low = (l: string) => l.toLocaleLowerCase('tr-TR');
const ADDRESS_WORDS = /(mah\.?|mahallesi|cad\.?|caddesi|sok\.?|sokak|sk\.|bulv|bulvarı|blv|no\s*[:.]|kat\s*[:.]|d\s*[:.]\s*\d|osb|organize|plaza|apt|posta kodu|\b\d{5}\b|\/\s*[A-ZÇĞİÖŞÜ][a-zçğıöşü]+$)/i;

const titleCase = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/(^|\s)(\S)/g, (_m, a: string, b: string) => a + b.toLocaleUpperCase('tr-TR'));

function normPhone(raw: string): string {
  let d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('+90')) d = '0' + d.slice(3);
  else if (d.startsWith('90') && d.length === 12) d = '0' + d.slice(2);
  else if (d.length === 10 && /^[2-5]/.test(d)) d = '0' + d;
  if (/^0\d{10}$/.test(d)) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
  return raw.trim();
}

export function parseCardText(text: string): ParsedCard {
  const lines = text.split('\n').map((l) => l.replace(/[|_•·]+/g, ' ').replace(/\s{2,}/g, ' ').trim()).filter((l) => l.length > 1);
  const used = new Set<number>();
  const out: ParsedCard = { fullName: '', title: '', company: '', phone: '', phone2: '', email: '', website: '', address: '' };

  const emailRe = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
  const webRe = /\b((https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|com\.tr|net\.tr|org\.tr|gov\.tr|tr|biz|info|io|co)(\/\S*)?)\b/i;
  const phoneRe = /(\+?\s?9?0?\s?\(?0?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2})/g;

  lines.forEach((l, i) => {
    const em = l.match(emailRe);
    if (em && !out.email) { out.email = em[0].toLowerCase(); used.add(i); }
    const phones = [...l.matchAll(phoneRe)].map((m) => m[1]).filter((p) => p.replace(/\D/g, '').length >= 10);
    if (phones.length) {
      for (const p of phones) {
        const n = normPhone(p);
        // "Gsm/Cep/M" geçen satır cep telefonu sayılır
        const mobile = /gsm|cep|mob|m\s*[:.]/i.test(l) || /^05/.test(n);
        if (mobile && !out.phone) out.phone = n;
        else if (!out.phone2 && n !== out.phone) out.phone2 = n;
        else if (!out.phone) out.phone = n;
      }
      used.add(i);
    }
    if (!em) {
      const w = l.match(webRe);
      if (w && !out.website && !/@/.test(l)) { out.website = w[1].replace(/^https?:\/\//i, '').toLowerCase(); if (l.length - w[0].length < 6) used.add(i); }
    }
  });
  if (!out.phone && out.phone2) { out.phone = out.phone2; out.phone2 = ''; }

  const isTitle = (l: string) => TITLE_WORDS_RE.test(low(l)) && !STRONG_CO.test(low(l));
  // Adres: adres kelimeleri geçen satırlar (birden fazla olabilir)
  const addr: string[] = [];
  lines.forEach((l, i) => { if (!used.has(i) && ADDRESS_WORDS.test(l) && !isTitle(l) && !STRONG_CO.test(low(l))) { addr.push(l); used.add(i); } });
  out.address = addr.join(', ');

  // Firma: önce kesin işaretliler (A.Ş., Ltd. Şti.…), sonra sektör kelimesi geçen ama ünvan olmayan satır
  let ci = lines.findIndex((l, i) => !used.has(i) && STRONG_CO.test(low(l)));
  if (ci < 0) ci = lines.findIndex((l, i) => !used.has(i) && COMPANY_WORDS.test(low(l)) && !isTitle(l));
  if (ci >= 0) { out.company = lines[ci]; used.add(ci); }
  else if (out.email) {
    const dom = out.email.split('@')[1]?.split('.')[0];
    if (dom && !/gmail|hotmail|outlook|yahoo|yandex|icloud/i.test(dom)) out.company = titleCase(dom);
  }

  // Ünvan
  const ti = lines.findIndex((l, i) => !used.has(i) && isTitle(l) && l.length < 60);
  if (ti >= 0) { out.title = lines[ti]; used.add(ti); }

  // Ad soyad: 2-4 kelimelik, rakamsız, harf ağırlıklı satır (genelde ünvanın hemen üstünde)
  const isName = (l: string) => /^[A-Za-zÇĞİÖŞÜçğıöşü.'\s-]{4,40}$/.test(l) && l.split(/\s+/).length >= 2 && l.split(/\s+/).length <= 4 && !COMPANY_WORDS.test(low(l)) && !STRONG_CO.test(low(l)) && !isTitle(l);
  const near = ti > 0 && !used.has(ti - 1) && isName(lines[ti - 1]) ? ti - 1 : -1;
  const ni = near >= 0 ? near : lines.findIndex((l, i) => !used.has(i) && isName(l));
  if (ni >= 0) { out.fullName = /^[A-ZÇĞİÖŞÜ\s.'-]+$/.test(lines[ni]) ? titleCase(lines[ni]) : lines[ni]; used.add(ni); }
  if (!out.company) {
    const rest = lines.find((l, i) => !used.has(i) && l.length > 3 && !/\d{3}/.test(l));
    if (rest) out.company = rest;
  }
  return out;
}
