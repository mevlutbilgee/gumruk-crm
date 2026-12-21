// Harita & rota: ziyaret edilecek firmaları seç, sırayı optimize et, Google Haritalar'da
// yol tarifini aç ve istersen ziyaretleri takvime ekle. (Google API anahtarı gerektirmez.)
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CalendarPlus, Crosshair, ExternalLink, MapPin, Navigation, Route, Search, Shuffle, Target, Building2, X } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import type { GeoPoint } from '@/data/types';
import { CITIES } from '@/lib/constants';
import { addDays, cx, matches, today } from '@/lib/utils';
import { EmptyState, Field, Modal, PageHeader, Segmented, useToast } from '@/components/ui';
import { ExcelMenu } from '@/components/ExcelMenu';

interface Stop { key: string; type: 'customer' | 'lead'; id: string; name: string; city: string; district?: string; address?: string; location?: GeoPoint }

const stopQuery = (s: Stop) => (s.location ? `${s.location.lat},${s.location.lng}` : [s.name, s.address, s.district, s.city].filter(Boolean).join(', '));
const R = 6371;
function km(a: GeoPoint, b: GeoPoint) {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180; const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** En yakın komşu + 2-opt ile kısa sıra (yalnızca koordinatı olan duraklar için). */
function optimize(start: GeoPoint | null, stops: Stop[], roundTrip: boolean): Stop[] {
  const geo = stops.filter((s) => s.location); const rest = stops.filter((s) => !s.location);
  if (geo.length < 2) return [...geo, ...rest];
  const order: Stop[] = []; const left = [...geo];
  let cur: GeoPoint = start ?? left[0].location!;
  if (!start) order.push(left.shift()!);
  while (left.length) {
    let bi = 0; let bd = Infinity;
    left.forEach((s, i) => { const d = km(cur, s.location!); if (d < bd) { bd = d; bi = i; } });
    const [n] = left.splice(bi, 1); order.push(n); cur = n.location!;
  }
  const pts = (o: Stop[]) => [...(start ? [start] : []), ...o.map((s) => s.location!), ...(roundTrip && start ? [start] : [])];
  const len = (o: Stop[]) => { const p = pts(o); let t = 0; for (let i = 1; i < p.length; i++) t += km(p[i - 1], p[i]); return t; };
  let best = order; let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) for (let k = i + 1; k < best.length; k++) {
      const cand = [...best.slice(0, i), ...best.slice(i, k + 1).reverse(), ...best.slice(k + 1)];
      if (len(cand) + 0.01 < len(best)) { best = cand; improved = true; }
    }
  }
  return [...best, ...rest];
}

/** Google Haritalar yol tarifi bağlantıları (her bağlantıda en fazla 9 ara durak). */
function directionLinks(origin: string, stops: Stop[], roundTrip: boolean): string[] {
  const points = [...stops.map(stopQuery), ...(roundTrip && origin ? [origin] : [])];
  const links: string[] = [];
  let from = origin;
  let i = 0;
  while (i < points.length) {
    const chunk = points.slice(i, i + 10);
    const dest = chunk[chunk.length - 1]; const way = chunk.slice(0, -1);
    const p = new URLSearchParams({ api: '1', travelmode: 'driving', destination: dest });
    if (from) p.set('origin', from);
    if (way.length) p.set('waypoints', way.join('|'));
    links.push(`https://www.google.com/maps/dir/?${p.toString()}`);
    from = dest; i += 10;
  }
  return links;
}

export default function RoutePlanner() {
  const { user, can } = usePermissions();
  const toast = useToast();
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const company = useDb((d) => d.company);
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [src, setSrc] = useState<'all' | 'customer' | 'lead'>('all');
  const [onlyGeo, setOnlyGeo] = useState(false);
  const [stops, setStops] = useState<Stop[]>([]);
  const [startMode, setStartMode] = useState<'here' | 'office' | 'custom'>('here');
  const [here, setHere] = useState<GeoPoint | null>(null);
  const [custom, setCustom] = useState('');
  const [roundTrip, setRoundTrip] = useState(true);
  const [planOpen, setPlanOpen] = useState(false);

  const pool: Stop[] = useMemo(() => [
    ...customers.filter((c) => c.status !== 'passive').map((c) => ({ key: `c:${c.id}`, type: 'customer' as const, id: c.id, name: c.companyName, city: c.city, district: c.district, address: c.address, location: c.location })),
    ...leads.filter((l) => !['won', 'lost'].includes(l.stage)).map((l) => ({ key: `l:${l.id}`, type: 'lead' as const, id: l.id, name: l.companyName, city: l.city, district: l.district, address: l.address, location: l.location })),
  ], [customers, leads]);
  const districts = useMemo(() => [...new Set(pool.filter((p) => !city || p.city === city).map((p) => p.district).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'tr')), [pool, city]);
  const chosen = new Set(stops.map((s) => s.key));
  const results = pool.filter((p) => (src === 'all' || p.type === src) && (!city || p.city === city) && (!district || p.district === district) && (!onlyGeo || p.location) && matches(q, p.name, p.address, p.district)).slice(0, 80);

  const getHere = () => navigator.geolocation?.getCurrentPosition(
    (p) => { setHere({ lat: p.coords.latitude, lng: p.coords.longitude }); toast('Konumunuz alındı.'); },
    () => toast('Konum alınamadı; tarayıcı konum iznini kontrol edin.', 'error'), { enableHighAccuracy: true, timeout: 15000 });
  const origin = startMode === 'here' ? (here ? `${here.lat},${here.lng}` : '') : startMode === 'office' ? company.address : custom.trim();
  const startGeo = startMode === 'here' ? here : null;
  const links = stops.length ? directionLinks(origin, stops, roundTrip && !!origin) : [];
  const move = (i: number, d: number) => setStops((s) => { const n = [...s]; const j = i + d; if (j < 0 || j >= n.length) return s; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const geoCount = stops.filter((s) => s.location).length;
  const distance = useMemo(() => {
    const p = [...(startGeo ? [startGeo] : []), ...stops.filter((s) => s.location).map((s) => s.location!), ...(roundTrip && startGeo ? [startGeo] : [])];
    let t = 0; for (let i = 1; i < p.length; i++) t += km(p[i - 1], p[i]);
    return Math.round(t * 1.3); // kuş uçuşu → yaklaşık yol
  }, [stops, startGeo, roundTrip]);
  const embed = stops.length ? `https://maps.google.com/maps?saddr=${encodeURIComponent(origin || stopQuery(stops[0]))}&daddr=${encodeURIComponent((origin ? stops : stops.slice(1)).slice(0, 9).map(stopQuery).join(' to:') || stopQuery(stops[0]))}&output=embed` : '';

  return (
    <>
      <PageHeader title="Harita & Rota" description="Ziyaret edilecek firmaları seçin; sistem sırayı en kısa yola göre dizsin, Google Haritalar'da yol tarifiyle açın. Örn. İzmir → Çiğli'ye giderken yol üstündeki 5-6 firma."  actions={<ExcelMenu sheet="route" />} />
      <div className="route-layout">
        <div className="card">
          <div className="card__head"><div><h3>Firma seç</h3><div className="subtle">Konumu kayıtlı firmalar <MapPin size={11} style={{ verticalAlign: -1 }} /> ile gösterilir ve sıralamaya dahil edilir.</div></div></div>
          <div className="filters">
            <div className="filters__search"><Search size={15} /><input className="input" placeholder="Firma, adres ara…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <select className="select" value={city} onChange={(e) => { setCity(e.target.value); setDistrict(''); }}><option value="">Tüm iller</option>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
            <select className="select" value={district} onChange={(e) => setDistrict(e.target.value)} disabled={!districts.length}><option value="">Tüm ilçeler</option>{districts.map((d) => <option key={d}>{d}</option>)}</select>
            <Segmented value={src} onChange={setSrc} options={[{ value: 'all', label: 'Tümü' }, { value: 'customer', label: 'Müşteri' }, { value: 'lead', label: 'Aday' }]} />
            <label className="check"><input type="checkbox" checked={onlyGeo} onChange={(e) => setOnlyGeo(e.target.checked)} /> Sadece konumu olanlar</label>
          </div>
          <div className="route-pool">
            {results.length === 0 ? <EmptyState title="Firma bulunamadı" /> : results.map((p) => (
              <label key={p.key} className={cx('route-pick', chosen.has(p.key) && 'on')}>
                <input type="checkbox" checked={chosen.has(p.key)} onChange={(e) => setStops((s) => (e.target.checked ? [...s, p] : s.filter((x) => x.key !== p.key)))} />
                {p.type === 'customer' ? <Building2 size={15} /> : <Target size={15} />}
                <span style={{ minWidth: 0, flex: 1 }}><div className="strong ellipsis">{p.name}</div><div className="subtle ellipsis">{[p.district, p.city].filter(Boolean).join(' / ')}{p.address ? ` · ${p.address}` : ''}</div></span>
                {p.location && <MapPin size={14} color="var(--success)" aria-label="Konum kayıtlı" />}
              </label>
            ))}
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card__head"><div><h3><Route size={16} style={{ verticalAlign: -3 }} /> Rota ({stops.length} durak)</h3>{stops.length > 0 && <div className="subtle">{geoCount > 1 && startGeo ? `≈ ${distance} km · ` : ''}{stops.length - geoCount > 0 ? `${stops.length - geoCount} durağın konumu yok, adresle aranır` : 'Tüm durakların konumu var'}</div>}</div>
              {stops.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => setStops([])}>Temizle</button>}</div>
            <div className="card__body stack" style={{ gap: 12 }}>
              <Field label="Başlangıç noktası">
                <Segmented value={startMode} onChange={setStartMode} options={[{ value: 'here', label: 'Bulunduğum yer' }, { value: 'office', label: 'Ofis' }, { value: 'custom', label: 'Adres yaz' }]} />
                {startMode === 'here' && <button className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={getHere}><Crosshair size={14} /> {here ? 'Konum alındı · yenile' : 'Konumumu al'}</button>}
                {startMode === 'office' && <div className="subtle" style={{ marginTop: 6 }}>{company.address || 'Ayarlar → Firma bilgilerinde adres yok'}</div>}
                {startMode === 'custom' && <input className="input" style={{ marginTop: 8 }} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Örn. Alsancak, İzmir" />}
              </Field>
              <label className="check"><input type="checkbox" checked={roundTrip} onChange={(e) => setRoundTrip(e.target.checked)} /> Başlangıç noktasına geri dön</label>
              {stops.length === 0 ? <div className="subtle">Soldan ziyaret edilecek firmaları işaretleyin.</div> : (
                <ol className="route-stops">
                  {stops.map((s, i) => (
                    <li key={s.key}>
                      <span className="route-stops__n">{i + 1}</span>
                      <span style={{ minWidth: 0, flex: 1 }}><div className="strong ellipsis">{s.name}</div><div className="subtle ellipsis">{[s.district, s.city].filter(Boolean).join(' / ')}{!s.location && ' · konum yok'}</div></span>
                      <button className="btn btn-ghost btn-icon btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Yukarı"><ArrowUp size={14} /></button>
                      <button className="btn btn-ghost btn-icon btn-sm" onClick={() => move(i, 1)} disabled={i === stops.length - 1} aria-label="Aşağı"><ArrowDown size={14} /></button>
                      <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setStops((x) => x.filter((y) => y.key !== s.key))} aria-label="Çıkar"><X size={14} /></button>
                    </li>
                  ))}
                </ol>
              )}
              {stops.length > 1 && <button className="btn btn-secondary" disabled={geoCount < 2} title={geoCount < 2 ? 'Sıralama için en az 2 durağın konumu kayıtlı olmalı' : undefined}
                onClick={() => { setStops((s) => optimize(startGeo, s, roundTrip)); toast('Duraklar en kısa yola göre sıralandı.'); }}><Shuffle size={15} /> Sırayı optimize et</button>}
              {links.map((l, i) => (
                <a key={l} className="btn btn-primary" href={l} target="_blank" rel="noopener noreferrer"><Navigation size={16} /> {links.length > 1 ? `Google Haritalar'da aç (${i + 1}. bölüm)` : "Google Haritalar'da yol tarifi"} <ExternalLink size={14} /></a>
              ))}
              {links.length > 1 && <div className="subtle">Google bir bağlantıda en fazla 10 durağa izin verdiği için rota bölümlere ayrıldı.</div>}
              {stops.length > 0 && can('calendar.manage') && <button className="btn btn-secondary" onClick={() => setPlanOpen(true)}><CalendarPlus size={15} /> Ziyaretleri takvime ekle</button>}
            </div>
          </div>
          {embed && <div className="card route-map"><iframe title="Rota önizleme" src={embed} loading="lazy" referrerPolicy="no-referrer-when-downgrade" /></div>}
        </div>
      </div>
      <PlanModal open={planOpen} onClose={() => setPlanOpen(false)} stops={stops} userId={user?.id ?? ''} />
    </>
  );
}

function PlanModal({ open, onClose, stops, userId }: { open: boolean; onClose: () => void; stops: Stop[]; userId: string }) {
  const toast = useToast();
  const [date, setDate] = useState(addDays(today(), 1));
  const [start, setStart] = useState('09:30');
  const [each, setEach] = useState(60);
  const [gap, setGap] = useState(30);
  const save = () => {
    let [h, m] = start.split(':').map(Number);
    for (const s of stops) {
      actions.saveEvent({ title: `${s.name} ziyareti`, kind: 'visit', date, time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, duration: each, userIds: [userId], related: { type: s.type, id: s.id }, location: [s.address, s.district, s.city].filter(Boolean).join(', '), remindBefore: 30 });
      const t = h * 60 + m + each + gap; h = Math.floor(t / 60); m = t % 60;
    }
    toast(`${stops.length} ziyaret takvime eklendi.`); onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title="Ziyaret planı" subtitle="Her durak için sırayla takviminize ziyaret etkinliği eklenir (30 dk önce hatırlatmalı)."
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Takvime ekle</button></>}>
      <div className="form-grid">
        <Field label="Tarih"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="İlk ziyaret saati"><input type="time" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Ziyaret süresi (dk)"><input type="number" className="input" min={15} step={15} value={each} onChange={(e) => setEach(Number(e.target.value))} /></Field>
        <Field label="Yol payı (dk)"><input type="number" className="input" min={0} step={5} value={gap} onChange={(e) => setGap(Number(e.target.value))} /></Field>
      </div>
    </Modal>
  );
}
