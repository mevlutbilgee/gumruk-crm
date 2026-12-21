// Hayali (demo) veri üreticisi. Deterministik PRNG kullanır; tarihler "bugün"e
// göre göreli üretilir ki demo her zaman güncel görünsün.
import { BANK_ACCOUNTS, CERTIFICATES, DEFAULT_ROLE_PERMISSIONS, LEAD_PLANNING, LEAD_SOURCES, LEAD_STAGES, SECTORS, SEED_CITIES } from '@/lib/constants';
import { addDays, addMonths, buildSchedule, listPriceFor, today, uid } from '@/lib/utils';
import { DEFAULT_AUTOMATIONS, DEFAULT_TEMPLATES } from '@/lib/messaging';
import { modulesSeed } from './seedModules';
import type {
  Activity, ActivityType, AuditEntry, BillingCycle, Customer, Database, Invoice, Lead, LeadSource, Payment, Receipt,
  ServicePackage, Subscription, Task, User,
} from './types';

export const DB_VERSION = 12;

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSeed(): Database {
  const rnd = mulberry32(20261123);
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rnd() * arr.length)];
  const int = (min: number, max: number) => Math.floor(rnd() * (max - min + 1)) + min;
  const chance = (p: number) => rnd() < p;
  const T = today();
  const minDate = (a: string, b: string) => (a < b ? a : b);
  const iso = (d: string, h = int(8, 18), m = int(0, 59)) => new Date(`${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).toISOString();

  // ----- Kullanıcılar -----
  const users: User[] = [
    { id: 'u_admin', name: 'Murat Kahraman', email: 'murat@ornekgumruk.com', role: 'admin', title: 'Genel Müdür', phone: '0532 111 22 33', active: true, createdAt: iso(addDays(T, -720)) },
    { id: 'u_manager', name: 'Mehmet Kaya', email: 'mehmet@ornekgumruk.com', role: 'manager', title: 'Operasyon Müdürü', phone: '0533 222 33 44', active: true, createdAt: iso(addDays(T, -650)) },
    { id: 'u_sales1', name: 'Elif Demir', email: 'elif@ornekgumruk.com', role: 'sales', title: 'Kıdemli Satış Uzmanı', phone: '0535 333 44 55', active: true, createdAt: iso(addDays(T, -500)) },
    { id: 'u_sales2', name: 'Burak Şahin', email: 'burak@ornekgumruk.com', role: 'sales', title: 'Satış Temsilcisi', phone: '0536 444 55 66', active: true, createdAt: iso(addDays(T, -300)) },
    { id: 'u_acc', name: 'Zeynep Arslan', email: 'zeynep@ornekgumruk.com', role: 'accounting', title: 'Muhasebe Sorumlusu', phone: '0537 555 66 77', active: true, createdAt: iso(addDays(T, -420)) },
    { id: 'u_viewer', name: 'Can Öztürk', email: 'can@ornekgumruk.com', role: 'viewer', title: 'Stajyer', active: true, createdAt: iso(addDays(T, -60)) },
    { id: 'u_old', name: 'Selin Aydın', email: 'selin@ornekgumruk.com', role: 'sales', title: 'Satış Temsilcisi', active: false, createdAt: iso(addDays(T, -800)) },
  ];
  const owners = ['u_sales1', 'u_sales2', 'u_manager', 'u_sales1'];

  // ----- Hizmet paketleri (hizmet çeşitleri) -----
  const packages: ServicePackage[] = SERVICE_CATALOG.map((x) => ({
    ...x, id: `p_${x.code.toLowerCase()}`, active: true, createdAt: iso(addDays(T, -720)),
  }));

  // ----- Müşteriler -----
  const prefixes = ['Anadolu', 'Ege', 'Marmara', 'Akdeniz', 'Karadeniz', 'Toros', 'Kuzey', 'Yıldız', 'Atlas', 'Boğaziçi', 'Kapadokya', 'Mavi', 'Doruk', 'Lider', 'Avrasya', 'Orion', 'Delta', 'Nova', 'Meridyen', 'Liman', 'Körfez', 'Zirve', 'Başak', 'Ufuk', 'Safir', 'Efes', 'Selçuk', 'Pera', 'Galata', 'Asil', 'Tuna', 'Rota', 'Kartal', 'Zümrüt', 'Pusula', 'Sedef', 'Aksu', 'Çınar', 'Defne', 'Kaya', 'Ekin', 'Vizyon'];
  const sectorWord: Record<string, string> = {
    'Tekstil': 'Tekstil', 'Otomotiv Yan Sanayi': 'Otomotiv', 'Gıda': 'Gıda', 'Kimya': 'Kimya', 'Makine': 'Makina',
    'Elektronik': 'Elektronik', 'Mobilya': 'Mobilya', 'İnşaat Malzemeleri': 'Yapı', 'Medikal': 'Medikal',
    'E-ticaret': 'Dijital Ticaret', 'Tarım': 'Tarım Ürünleri', 'Lojistik': 'Lojistik', 'Ambalaj': 'Ambalaj', 'Enerji': 'Enerji',
  };
  const suffixes = ['A.Ş.', 'Ltd. Şti.', 'San. ve Tic. A.Ş.', 'İth. İhr. Ltd. Şti.'];
  const firstNames = ['Ahmet', 'Fatma', 'Mustafa', 'Emine', 'Ali', 'Hatice', 'Hasan', 'Zehra', 'Hüseyin', 'Merve', 'Murat', 'Seda', 'Kemal', 'Derya', 'Oğuz', 'Gizem', 'Serkan', 'Büşra', 'Tolga', 'Pınar', 'Emre', 'Cansu', 'Volkan', 'Ebru'];
  const lastNames = ['Yıldız', 'Çelik', 'Şimşek', 'Koç', 'Kurt', 'Özdemir', 'Aslan', 'Doğan', 'Kılıç', 'Arslan', 'Erdoğan', 'Polat', 'Aksoy', 'Tekin', 'Güneş', 'Korkmaz', 'Bulut', 'Karaca'];
  const titles = ['Dış Ticaret Müdürü', 'Satın Alma Müdürü', 'Genel Müdür', 'Finans Müdürü', 'Lojistik Sorumlusu', 'İhracat Uzmanı'];
  const taxOffices: Record<string, string> = { 'İstanbul': 'Kozyatağı', 'İzmir': 'Karşıyaka', 'Ankara': 'Çankaya', 'Mersin': 'Uray', 'Bursa': 'Nilüfer', 'Kocaeli': 'Tepecik' };
  const tagPool = ['VIP', 'Yoğun Hacim', 'AEO Adayı', 'Yeni', 'Sözleşme Yenileme', 'Çok Şubeli'];
  const weightedCities = ['İstanbul', 'İstanbul', 'İstanbul', 'İzmir', 'İzmir', 'Mersin', 'Mersin', 'Kocaeli', 'Bursa', 'Ankara', ...SEED_CITIES];
  const slug = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z0-9]/g, '');

  const customers: Customer[] = [];
  const payments: Payment[] = [];
  const horizon = addMonths(T, 12);

  for (let i = 0; i < 42; i++) {
    const sector = pick(SECTORS);
    const prefix = prefixes[i % prefixes.length];
    const companyName = `${prefix} ${sectorWord[sector]} ${pick(suffixes)}`;
    const city = pick(weightedCities);
    const fn = pick(firstNames); const ln = pick(lastNames);
    const status: Customer['status'] = i % 13 === 7 ? 'passive' : i % 17 === 5 ? 'suspended' : 'active';
    const startDate = addDays(T, -(status === 'active' ? int(5, 900) : int(300, 900)));
    const count = chance(0.45) ? 1 : chance(0.65) ? 2 : 3;
    const pkgIds = [...packages].sort(() => rnd() - 0.5).slice(0, count).map((p) => p.id);
    const subscriptions: Subscription[] = pkgIds.map((pid, k) => {
      const cycle: BillingCycle = chance(0.68) ? 'monthly' : 'yearly';
      const pkg = packages.find((p) => p.id === pid)!;
      const hasDiscount = chance(0.4);
      const percent = chance(0.75);
      return {
        id: uid('s_'),
        packageId: pid,
        billingCycle: cycle,
        startDate: k === 0 ? startDate : addDays(startDate, int(0, 120)),
        endDate: status === 'passive' ? addDays(T, -int(10, 90)) : undefined,
        listPrice: listPriceFor(pkg, cycle),
        discountType: (percent ? 'percent' : 'amount') as Subscription['discountType'],
        discountValue: hasDiscount ? (percent ? pick([5, 10, 15, 20]) : pick([500, 1000, 1500]) * (cycle === 'yearly' ? 6 : 1)) : 0,
        active: status !== 'passive',
      };
    }).map((s) => (s.startDate > T ? { ...s, startDate: T } : s));

    const id = `c_${String(i + 1).padStart(3, '0')}`;
    const createdAt = iso(startDate);
    customers.push({
      id, companyName, sector, city,
      taxNumber: String(int(1000000000, 9999999999)),
      taxOffice: taxOffices[city] ?? `${city} Merkez`,
      contactName: `${fn} ${ln}`,
      contactTitle: pick(titles),
      email: `${slug(fn)}.${slug(ln)}@${slug(prefix)}${slug(sectorWord[sector]).slice(0, 6)}.com.tr`,
      phone: `0${pick(['212', '216', '232', '324', '262', '224', '312'])} ${int(200, 999)} ${int(10, 99)} ${int(10, 99)}`,
      district: pick(['Merkez', 'Organize Sanayi', 'Serbest Bölge', 'Liman Bölgesi']),
      address: `${pick(['Atatürk', 'Cumhuriyet', 'İnönü', 'Gazi', 'Fevzi Çakmak'])} Cad. No:${int(1, 220)}`,
      website: `www.${slug(prefix)}${slug(sectorWord[sector]).slice(0, 6)}.com.tr`,
      startDate, status,
      ownerId: pick(owners),
      tags: chance(0.5) ? [pick(tagPool)] : [],
      notes: chance(0.3) ? 'Aylık hacim yüksek; beyanname süreleri kritik.' : undefined,
      subscriptions, certificates: [],
      createdAt, updatedAt: createdAt,
    });

    for (const s of subscriptions) {
      for (const row of buildSchedule(id, s, horizon)) {
        const past = row.dueDate < T;
        const overdue = past && (status === 'suspended' ? chance(0.6) : chance(0.06)) && row.dueDate > addDays(T, -75);
        const paid = past && !overdue;
        payments.push({
          ...row, id: uid('pay_'),
          status: paid ? 'paid' : 'pending',
          paidAt: paid ? iso(minDate(addDays(row.dueDate, int(-2, 5)), T)) : undefined,
          method: paid ? pick(['transfer', 'transfer', 'card', 'check'] as const) : undefined,
          invoiceNo: paid ? `GMR${row.dueDate.replace(/-/g, '').slice(0, 6)}${int(1000, 9999)}` : undefined,
        });
      }
    }
  }

  // ----- Potansiyel müşteriler -----
  const leadPrefixes = ['Altın', 'Gümüş', 'Kristal', 'Panorama', 'Aydın', 'Barış', 'Elit', 'Prestij', 'Titan', 'Sarp', 'Umut', 'Inci', 'Akya', 'Bera', 'Mira', 'Arya', 'Kumsal', 'Yaman', 'Nehir', 'Ilgaz', 'Tunç', 'Pera Global', 'Ada', 'Lotus'];
  const sources: LeadSource[] = ['website', 'referral', 'phone', 'fair', 'linkedin', 'email', 'other'];
  const leads: Lead[] = leadPrefixes.map((p, i) => {
    const stage = LEAD_STAGES[i % 6 === 4 ? 4 : i % 7 === 5 ? 5 : int(0, 3)];
    const sector = pick(SECTORS);
    const fn = pick(firstNames); const ln = pick(lastNames);
    const created = addDays(T, -int(1, 120));
    const nInterest = int(1, 3);
    return {
      id: `l_${String(i + 1).padStart(3, '0')}`,
      companyName: `${p} ${sectorWord[sector]} ${pick(suffixes)}`,
      sector, contactName: `${fn} ${ln}`, contactTitle: pick(titles),
      email: `${slug(fn)}@${slug(p)}${slug(sectorWord[sector]).slice(0, 5)}.com`,
      phone: `05${int(30, 55)} ${int(100, 999)} ${int(10, 99)} ${int(10, 99)}`,
      city: pick(weightedCities),
      source: pick(sources),
      stage: stage.key, probability: stage.probability,
      expectedCloseDate: addDays(T, int(-10, 75)),
      interests: [...packages].sort(() => rnd() - 0.5).slice(0, nInterest).map((pk) => ({
        packageId: pk.id, billingCycle: chance(0.6) ? 'monthly' : 'yearly',
        discountType: 'percent', discountValue: chance(0.3) ? pick([5, 10]) : 0,
      })),
      ownerId: pick(owners), certificates: [],
      tags: chance(0.35) ? [pick(['Sıcak', 'Fuar 2026', 'Fiyat Hassas', 'Kurumsal'])] : [],
      notes: chance(0.4) ? 'Mevcut müşavirlik firmasından memnun değil, teklif bekliyor.' : undefined,
      lostReason: stage.key === 'lost' ? pick(['Fiyat', 'Rakip firma ile devam', 'Bütçe ertelendi']) : undefined,
      createdAt: iso(created), updatedAt: iso(created),
    } satisfies Lead;
  });

  // ----- Aktiviteler -----
  const actTexts: Record<ActivityType, string[]> = {
    call: ['Aylık beyanname hacmi görüşüldü.', 'Fatura detayları için arandı.', 'Yeni sevkiyat planı hakkında bilgi alındı.', 'Teklif sonrası geri dönüş araması yapıldı.'],
    meeting: ['Ofiste tanışma toplantısı yapıldı.', 'Online toplantıda süreçler aktarıldı.', 'Yıllık sözleşme yenileme toplantısı.'],
    email: ['Fiyat teklifi e-posta ile gönderildi.', 'Mevzuat değişikliği bilgilendirmesi iletildi.', 'Eksik evrak listesi gönderildi.'],
    note: ['Karar verici: Genel Müdür.', 'Ödemelerde vade 30 gün talep ediyor.', 'Çin menşeli ürünlerde ek vergi sorusu var.'],
    system: ['Kayıt oluşturuldu.'],
  };
  const activities: Activity[] = [];
  const addActs = (entityType: 'customer' | 'lead', entityId: string, n: number, since: number) => {
    for (let k = 0; k < n; k++) {
      const type = pick(['call', 'meeting', 'email', 'note', 'call'] as ActivityType[]);
      activities.push({ id: uid('a_'), entityType, entityId, type, content: pick(actTexts[type]), userId: pick(owners), createdAt: iso(addDays(T, -int(0, since))) });
    }
  };
  customers.forEach((c) => addActs('customer', c.id, int(1, 4), 120));
  leads.forEach((l) => addActs('lead', l.id, int(1, 3), 40));

  // ----- Görevler -----
  const taskTemplates = [
    'Sözleşme yenileme görüşmesi', 'Teklif hazırla ve gönder', 'Geciken ödeme için ara', 'GTİP tespiti raporunu ilet',
    'YYS ön değerlendirme toplantısı', 'Fatura itirazını incele', 'Antrepo stok raporunu gönder', 'Tanışma toplantısı planla',
    'Mevzuat eğitimi organize et', 'Eksik vekaletname evrakını iste',
  ];
  const tasks: Task[] = Array.from({ length: 20 }, (_, i) => {
    const related = chance(0.5) ? customers[int(0, customers.length - 1)] : leads[int(0, leads.length - 1)];
    const isCust = 'subscriptions' in related;
    return {
      id: uid('t_'), title: pick(taskTemplates),
      description: chance(0.5) ? 'Detaylar müşteri kartındaki notlarda.' : undefined,
      dueDate: addDays(T, int(-4, 14)), priority: pick(['low', 'medium', 'high', 'medium'] as const),
      done: i % 5 === 0, assigneeId: i % 3 === 0 ? 'u_admin' : pick([...owners, 'u_acc']),
      relatedType: isCust ? 'customer' : 'lead', relatedId: related.id,
      createdBy: 'u_manager', createdAt: iso(addDays(T, -int(1, 20))),
    };
  });

  const audit: AuditEntry[] = [
    { id: uid('au_'), userId: 'u_admin', action: 'settings', entity: 'Bildirim', entityLabel: 'Bildirim ayarları güncellendi', createdAt: iso(addDays(T, -3)) },
    { id: uid('au_'), userId: 'u_sales1', action: 'create', entity: 'Müşteri', entityLabel: customers[3].companyName, createdAt: iso(addDays(T, -2)) },
    { id: uid('au_'), userId: 'u_acc', action: 'payment', entity: 'Ödeme', entityLabel: `${customers[5].companyName} tahsilatı`, createdAt: iso(addDays(T, -1)) },
  ];

  // ----- Sertifikalar (ayrı PRNG: diğer demo verisini değiştirmez) -----
  assignSeedCertificates(customers, leads);
  leads.forEach((l, i) => Object.assign(l, seedLeadExtras(l, i)));
  const { invoices, receipts } = seedFinance(customers, payments);

  return {
    version: DB_VERSION,
    users, packages, customers, leads, payments, invoices, receipts, activities, tasks, audit,
    emails: [],
    ...messagingSeed(),
    ...modulesSeed({ customers, leads }, true),
    rolePermissions: structuredClone(DEFAULT_ROLE_PERMISSIONS),
    notification: {
      enabled: true, frequency: 'daily', sendHour: 9, monthlyDay: 1, daysAhead: 7, includeOverdue: true,
      recipients: ['murat@ornekgumruk.com', 'zeynep@ornekgumruk.com'],
    },
    company: {
      name: 'Örnek Gümrük Müşavirliği Ltd. Şti.', email: 'info@ornekgumruk.com', phone: '0212 555 00 00',
      address: 'Halkalı Gümrük Müdürlüğü Karşısı, Küçükçekmece / İstanbul', taxNumber: '1234567890', currency: 'TRY', vatRate: 20,
    },
  };
}

/** Demo müşteri/adaylarına sektöre uygun sertifikalar atar (deterministik). */
export function assignSeedCertificates(customers: Customer[], leads: Lead[]) {
  const r = mulberry32(777);
  const sectorCerts: Record<string, string[]> = {
    'Gıda': ['ISO22000', 'HELAL', 'TSE'], 'Tarım': ['ISO22000', 'HELAL'], 'Elektronik': ['CE', 'TSE', 'ISO27001'],
    'Makine': ['CE', 'TSE'], 'Medikal': ['CE', 'ISO9001'], 'Kimya': ['ISO14001'], 'Enerji': ['ISO14001', 'CE'],
    'E-ticaret': ['ISO27001'], 'Lojistik': ['ISO27001', 'IG', 'IA'], 'Otomotiv Yan Sanayi': ['CE', 'ISO14001'],
  };
  const certsFor = (sector: string, strength: number) => {
    const out = new Set<string>();
    if (r() < 0.55 * strength) out.add('ISO9001');
    if (r() < 0.3 * strength) out.add('YYS');
    if (r() < 0.35 * strength) out.add('OI');
    if (r() < 0.12 * strength) out.add('IG');
    if (r() < 0.08 * strength) out.add('IA');
    if (r() < 0.2 * strength) out.add('DIIB');
    for (const c of sectorCerts[sector] ?? []) if (r() < 0.5 * strength) out.add(c);
    return CERTIFICATES.map((c) => c.code).filter((c) => out.has(c));
  };
  customers.forEach((c) => { c.certificates = certsFor(c.sector, 1); });
  leads.forEach((l) => { l.certificates = certsFor(l.sector, 0.6); });
}

/** Aday kayıtlarına Excel formatındaki takip alanlarını ekler (deterministik). */
export function seedLeadExtras(l: Lead, i: number): Partial<Lead> {
  const r = mulberry32(1000 + i);
  const T = today();
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(r() * arr.length)];
  const yes = (p: number) => r() < p;
  const exports = yes(0.75);
  return {
    leadCode: l.leadCode ?? `PM-${String(i + 1).padStart(4, '0')}`,
    district: l.district ?? pick(['Merkez', 'Organize Sanayi', 'Serbest Bölge', 'Liman Bölgesi']),
    followStatus: l.followStatus ?? (l.stage === 'lost' ? 'Pasif' : yes(0.85) ? 'Takipte' : 'Pasif'),
    planning: l.planning ?? (l.stage === 'won' || l.stage === 'lost' ? undefined : pick([...LEAD_PLANNING, LEAD_PLANNING[0]])),
    reference: l.reference ?? (l.source === 'referral' ? pick(['Mevcut müşteri referansı', 'Ticaret odası', 'Sektör derneği']) : LEAD_SOURCES[l.source]),
    lastContactDate: l.lastContactDate ?? addDays(T, -Math.floor(r() * 30)),
    lastMeetingDate: l.lastMeetingDate ?? (yes(0.6) ? addDays(T, -Math.floor(r() * 60) - 5) : undefined),
    profile: l.profile ?? {
      capacityReport: yes(0.6), imports: yes(0.7), exports,
      hasDiib: (l.certificates ?? []).includes('DIIB'), hasTurquality: exports && yes(0.15),
      ownIncentives: exports && yes(0.4), hasBroker: yes(0.8),
    },
  };
}

/**
 * Demo cari hareketleri: geçmiş dönem ödemeleri için kesilmiş faturalar, ödenenler
 * için tahsilat kayıtları ve birkaç müşteride devreden bakiye.
 */
export function seedFinance(customers: Customer[], payments: Payment[]): { invoices: Invoice[]; receipts: Receipt[] } {
  const r = mulberry32(4242);
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(r() * arr.length)];
  const T = today();
  const cust = new Map(customers.map((c) => [c.id, c]));
  const ts = new Date().toISOString();
  const invoices: Invoice[] = [];
  const receipts: Receipt[] = [];
  const seq: Record<string, number> = {};
  const billable = payments.filter((p) => p.dueDate <= T && cust.has(p.customerId)).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  for (const p of billable) {
    const c = cust.get(p.customerId)!;
    const y = p.dueDate.slice(0, 4);
    seq[y] = (seq[y] ?? 0) + 1;
    const invoiceNo = `MCN${y}${String(seq[y]).padStart(9, '0')}`;
    p.invoiceNo = invoiceNo;
    invoices.push({
      id: `inv_${p.id}`, kind: 'invoice', customerId: c.id, buyerName: c.companyName, invoiceNo, invoiceDate: p.dueDate,
      createdDate: p.dueDate, scenario: pick(['TICARIFATURA', 'TICARIFATURA', 'TEMELFATURA', 'EARSIVFATURA']), amount: p.amount, createdAt: ts,
    });
    if (p.status === 'paid') {
      // Bankadan gelen ödemelerde firma adı çoğu zaman kısaltılmış yazılır
      const short = c.companyName.split(' ').slice(0, r() < 0.4 ? 1 : 2).join(' ');
      receipts.push({ id: `rc_${p.id}`, customerId: c.id, payerName: r() < 0.5 ? short : c.companyName, amount: p.amount, date: (p.paidAt ?? p.dueDate).slice(0, 10), account: pick(BANK_ACCOUNTS), createdAt: ts });
    }
  }
  // Devreden bakiye: her 9 müşteriden biri, kısmen ödenmiş
  customers.filter((_, i) => i % 9 === 2).forEach((c) => {
    const amount = Math.round(5 + r() * 20) * 1000;
    const first = [...invoices.filter((i) => i.customerId === c.id)].sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate))[0]?.invoiceDate ?? T;
    invoices.push({ id: `inv_op_${c.id}`, kind: 'opening', customerId: c.id, buyerName: c.companyName, invoiceNo: '', invoiceDate: addDays(first, -1), amount, note: `${Number(first.slice(0, 4)) - 1} yılından devreden bakiye`, createdAt: ts });
    if (r() < 0.6) receipts.push({ id: `rc_op_${c.id}`, customerId: c.id, payerName: c.companyName, amount: Math.round(amount / 2), date: addDays(first, 20) < T ? addDays(first, 20) : T, account: pick(BANK_ACCOUNTS), createdAt: ts });
  });
  return { invoices, receipts };
}

export function messagingSeed() {
  const ts = new Date().toISOString();
  return {
    templates: DEFAULT_TEMPLATES.map((t) => ({ ...t, createdAt: ts, updatedAt: ts })),
    campaigns: [],
    automations: structuredClone(DEFAULT_AUTOMATIONS),
  };
}

/** v8 → v9: e-posta şablonları, toplu gönderim ve otomatik bildirimler; "Toplu e-posta" yetkisi admin/müdüre eklenir. */
export function migrateV8(db: Database): Database {
  const rp = { ...db.rolePermissions };
  for (const r of ['admin', 'manager'] as const) if (!rp[r].includes('messages.send')) rp[r] = [...rp[r], 'messages.send'];
  return { ...db, version: 9, ...messagingSeed(), rolePermissions: rp };
}

/** v7 → v8: mevcut veriyi korur; aday takip alanları ve demo cari hareketleri eklenir. */
export function migrateV7(db: Database): Database {
  const payments = db.payments.map((p) => ({ ...p }));
  const fin = seedFinance(db.customers, payments);
  return {
    ...db, version: DB_VERSION, payments,
    leads: db.leads.map((l, i) => ({ ...l, ...seedLeadExtras(l, i) })),
    invoices: fin.invoices, receipts: fin.receipts,
  };
}

/** Hizmet çeşitleri. Fiyatlar örnek (demo) değerlerdir; Hizmet Paketleri sayfasından veya içe aktarmayla güncellenir. */
export const SERVICE_CATALOG: Omit<ServicePackage, 'id' | 'createdAt' | 'active'>[] = [
  { code: 'DIIB', name: 'DİİB', color: '#2563eb', monthlyPrice: 9500, yearlyPrice: 102000,
    description: 'Dahilde İşleme İzin Belgesi başvurusu, revizyonu, takibi ve kapatma işlemleri.',
    features: ['Belge başvurusu ve revizyon', 'İhracat taahhüdü takibi', 'Belge kapatma işlemleri'] },
  { code: 'YYS', name: 'YYS', color: '#1d4ed8', monthlyPrice: 15000, yearlyPrice: 162000,
    description: 'Yetkilendirilmiş Yükümlü Sertifikası (AEO) başvuru hazırlığı ve süreç yönetimi.',
    features: ['Ön değerlendirme', 'Başvuru dosyası hazırlığı', 'Denetim süreci desteği'] },
  { code: 'IZG', name: 'İzinli Gönderici', color: '#7c3aed', monthlyPrice: 8500, yearlyPrice: 91800,
    description: 'İzinli gönderici statüsü başvurusu ve transit işlemlerin yürütülmesi.',
    features: ['Statü başvurusu', 'Transit (NCTS) işlemleri', 'Teminat yönetimi'] },
  { code: 'YFR', name: 'YFR', color: '#9333ea', monthlyPrice: 7500, yearlyPrice: 81000,
    description: 'YFR başvuru ve süreç danışmanlığı.',
    features: ['Başvuru hazırlığı', 'Süreç takibi'] },
  { code: 'OKSB', name: 'OKSB', color: '#0891b2', monthlyPrice: 8000, yearlyPrice: 86400,
    description: 'Onaylanmış Kişi Statü Belgesi başvurusu ve süreç takibi.',
    features: ['Başvuru dosyası', 'Mevzuat uyum kontrolü', 'Süreç takibi'] },
  { code: 'SKNT', name: 'Sonradan Kontrol', color: '#dc2626', monthlyPrice: 10000, yearlyPrice: 108000,
    description: 'Gümrük sonradan kontrol ve denetim süreçlerinde firma adına destek.',
    features: ['Ön risk analizi', 'Denetim sürecinde temsil', 'Savunma ve itiraz hazırlığı'] },
  { code: 'GDAV', name: 'Gümrük Danışmanlığı / Davası', color: '#b45309', monthlyPrice: 12000, yearlyPrice: 129600,
    description: 'Gümrük mevzuatı danışmanlığı, idari itiraz ve dava süreçlerinin takibi.',
    features: ['Mevzuat danışmanlığı', 'İdari itiraz dilekçeleri', 'Dava süreci takibi'] },
  { code: 'GMUS', name: 'Gümrük Müşavirliği', color: '#0d9488', monthlyPrice: 12500, yearlyPrice: 135000,
    description: 'İthalat, ihracat ve transit beyannamelerinin hazırlanması ve gümrük işlemleri.',
    features: ['Beyanname işlemleri', 'GTİP ve tarife tespiti', 'Vergi hesaplamaları'] },
  { code: 'YGM', name: 'YGM', color: '#0f766e', monthlyPrice: 11000, yearlyPrice: 118800,
    description: 'Yetkilendirilmiş Gümrük Müşaviri hizmetleri ve tespit işlemleri.',
    features: ['Tespit ve onay işlemleri', 'Raporlama', 'Süreç danışmanlığı'] },
  { code: 'IHTS', name: 'İhracat Teşvikleri', color: '#16a34a', monthlyPrice: 6500, yearlyPrice: 70200,
    description: 'İhracata yönelik devlet destekleri ve teşviklerin başvuru ve takibi.',
    features: ['Destek analizi', 'Başvuru hazırlığı', 'Hak ediş takibi'] },
  { code: 'YTS', name: 'Yatırım Teşvik', color: '#15803d', monthlyPrice: 9000, yearlyPrice: 97200,
    description: 'Yatırım teşvik belgesi başvurusu, revizyonu ve kapatma işlemleri.',
    features: ['Belge başvurusu', 'Revizyon işlemleri', 'Tamamlama vizesi'] },
  { code: 'KSGB', name: 'KOSGEB', color: '#ea580c', monthlyPrice: 5000, yearlyPrice: 54000,
    description: 'KOSGEB destek programlarına başvuru ve proje takibi.',
    features: ['Program uygunluk analizi', 'Başvuru hazırlığı', 'Proje raporlama'] },
  { code: 'TKNT', name: 'Tarife Kontenjanı', color: '#ca8a04', monthlyPrice: 6000, yearlyPrice: 64800,
    description: 'Tarife kontenjanı başvuruları ve tahsis süreçlerinin takibi.',
    features: ['Kontenjan başvurusu', 'Tahsis takibi', 'Kullanım raporlaması'] },
  { code: 'TRQ', name: 'Turquality', color: '#db2777', monthlyPrice: 14000, yearlyPrice: 151200,
    description: 'Turquality destek programı başvuru ve süreç danışmanlığı.',
    features: ['Ön değerlendirme', 'Başvuru dosyası', 'Harcama ve destek takibi'] },
  { code: 'YSD', name: 'Yeşil Dönüşüm', color: '#65a30d', monthlyPrice: 8500, yearlyPrice: 91800,
    description: 'Yeşil dönüşüm ve sınırda karbon düzenlemesi uyum süreçleri.',
    features: ['Uyum analizi', 'Raporlama desteği', 'Destek programı başvuruları'] },
  { code: 'NKUL', name: 'Nihai Kullanım', color: '#4f46e5', monthlyPrice: 7000, yearlyPrice: 75600,
    description: 'Nihai kullanım izni kapsamında ithalat süreçlerinin yönetimi.',
    features: ['İzin başvurusu', 'Kullanım takibi', 'Hesap kapatma'] },
  { code: 'KAJ', name: 'Kalkınma Ajansı', color: '#0284c7', monthlyPrice: 5500, yearlyPrice: 59400,
    description: 'Kalkınma ajansı destek ve hibe programı başvuruları.',
    features: ['Program takibi', 'Proje başvurusu', 'Uygulama ve raporlama'] },
];
