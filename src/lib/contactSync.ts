// ---------------------------------------------------------------------------
// Firma yetkilisi ↔ Kişiler eşitlemesi
// Müşteri/aday kaydındaki "yetkili kişi", Kişiler modülünde o firmaya bağlı bir
// kişi kartı olarak tutulur. Aynı kişi ikinci kez oluşturulmaz: önce firmaya
// bağlı aynı adlı kişi, sonra aynı ad + (e-posta | telefon | firma adı) aranır.
// Mevcut kişide yalnızca boş alanlar doldurulur; kullanıcının girdiği bilgi ezilmez.
// ---------------------------------------------------------------------------
import { splitName } from '@/data/seedModules';
import type { Contact, Customer, Database, Employment, Lead } from '@/data/types';
import { today, uid } from './utils';

type Company = (Customer | Lead) & { district?: string };
export type CompanyType = 'customer' | 'lead';

const fold = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const digits = (s?: string) => (s ?? '').replace(/\D/g, '').slice(-10);
const fullName = (c: Contact) => `${c.firstName} ${c.lastName}`.trim();

/** "Ahmet Bey", "Sn. Ayşe Kaya" → temiz ad; isim gibi görünmüyorsa boş döner. */
export function cleanContactName(raw?: string): string {
  let n = (raw ?? '').replace(/\s+/g, ' ').trim();
  n = n.replace(/^(sn\.?|sayın|bay|bayan|dr\.?)\s+/i, '').replace(/\s+(bey|hanım|hanim|b\.|h\.)$/i, '').trim();
  if (n.length < 3 || /[\d@]/.test(n) || !/\p{L}{2,}/u.test(n) || n === '-') return '';
  return n;
}

const linkedTo = (c: Contact, type: CompanyType, id: string) => c.employments.some((e) => e.entityType === type && e.entityId === id);

/** Firmaya bağlı, aynı adlı kişi (kartvizitten kişi eklerken çift kayıt olmasın). */
export function findLinkedContact(db: Database, type: CompanyType, id: string, name: string): Contact | undefined {
  const key = fold(cleanContactName(name) || name);
  return db.contacts.find((c) => linkedTo(c, type, id) && fold(fullName(c)) === key);
}

/** Bu firmanın yetkilisine karşılık gelen kişiyi bulur. */
function findMatch(db: Database, type: CompanyType, co: Company, name: string): Contact | undefined {
  const key = fold(name);
  const same = db.contacts.filter((c) => fold(fullName(c)) === key);
  return same.find((c) => linkedTo(c, type, co.id))
    ?? same.find((c) => (co.email && c.email && c.email.toLowerCase() === co.email.toLowerCase())
      || (digits(co.phone).length >= 7 && [c.phone, c.phone2].some((p) => digits(p) === digits(co.phone)))
      || c.employments.some((e) => fold(e.companyName) === fold(co.companyName)));
}

/** Yetkili kişiyi Kişiler'e ekler veya mevcut kişiyi firmaya bağlar. Değişiklik yoksa aynı db döner. */
export function ensurePrimaryContact(db: Database, type: CompanyType, co: Company): { db: Database; result: 'created' | 'linked' | 'none'; contactId?: string } {
  const name = cleanContactName(co.contactName);
  if (!name || (type === 'lead' && (co as Lead).convertedCustomerId)) return { db, result: 'none' };
  const ts = new Date().toISOString();
  const match = findMatch(db, type, co, name);

  if (match) {
    let employments = match.employments;
    let changed = false;
    const here = employments.find((e) => e.entityType === type && e.entityId === co.id);
    if (here) {
      if (!here.title && co.contactTitle) { employments = employments.map((e) => (e === here ? { ...e, title: co.contactTitle } : e)); changed = true; }
    } else {
      // Aynı firma adıyla bağsız bir görev varsa onu bağla, yoksa yeni güncel görev ekle
      const loose = employments.find((e) => !e.entityId && fold(e.companyName) === fold(co.companyName));
      employments = loose
        ? employments.map((e) => (e === loose ? { ...e, entityType: type, entityId: co.id, title: e.title || co.contactTitle } : e))
        : [{ id: uid('em_'), entityType: type, entityId: co.id, companyName: co.companyName, title: co.contactTitle || undefined, startDate: today(), current: true } as Employment, ...employments];
      changed = true;
    }
    const fill: Partial<Contact> = {};
    if (!match.email && co.email) fill.email = co.email;
    if (!match.phone && co.phone) fill.phone = co.phone;
    if (!match.city && co.city) fill.city = co.city;
    if (!match.district && co.district) fill.district = co.district;
    if (!changed && !Object.keys(fill).length) return { db, result: 'none', contactId: match.id };
    const next: Contact = { ...match, ...fill, employments, updatedAt: ts };
    return { db: { ...db, contacts: db.contacts.map((c) => (c.id === match.id ? next : c)) }, result: here ? 'none' : 'linked', contactId: match.id };
  }

  const contact: Contact = {
    id: uid('ct_'), ...splitName(name), kind: 'employee',
    email: co.email || undefined, phone: co.phone || undefined, city: co.city || undefined, district: co.district,
    employments: [{ id: uid('em_'), entityType: type, entityId: co.id, companyName: co.companyName, title: co.contactTitle || undefined, startDate: today(), current: true }],
    tags: ['Yetkili'], ownerId: co.ownerId, emailOptOut: co.emailOptOut || undefined, createdAt: ts, updatedAt: ts,
  };
  return { db: { ...db, contacts: [contact, ...db.contacts] }, result: 'created', contactId: contact.id };
}

/** Tüm firmaları tarar; kaç kişinin eklendiğini/bağlandığını döner. */
export function syncAllPrimaryContacts(db: Database): { db: Database; created: number; linked: number } {
  let created = 0, linked = 0;
  const step = (acc: Database, type: CompanyType, co: Company) => {
    const r = ensurePrimaryContact(acc, type, co);
    if (r.result === 'created') created++; else if (r.result === 'linked') linked++;
    return r.db;
  };
  let out = db.customers.reduce((acc, c) => step(acc, 'customer', c), db);
  out = db.leads.reduce((acc, l) => step(acc, 'lead', l), out);
  return { db: out, created, linked };
}

/** Yetkilisi Kişiler'de karşılığı olmayan firma sayısı (butonda gösterilir). */
export function missingPrimaryContacts(db: Database): number {
  // Tek geçişte indeks: firma + ad anahtarı (her render'da kişi listesini tekrar tekrar taramamak için)
  const have = new Set<string>();
  for (const c of db.contacts) {
    const key = fold(fullName(c));
    for (const e of c.employments) if (e.entityId) have.add(`${e.entityType}:${e.entityId}:${key}`);
  }
  const count = (type: CompanyType, co: Company) => {
    const name = cleanContactName(co.contactName);
    if (!name || (type === 'lead' && (co as Lead).convertedCustomerId)) return 0;
    return have.has(`${type}:${co.id}:${fold(name)}`) ? 0 : 1;
  };
  return db.customers.reduce((n, c) => n + count('customer', c), 0) + db.leads.reduce((n, l) => n + count('lead', l), 0);
}
