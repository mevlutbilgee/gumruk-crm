// ---------------------------------------------------------------------------
// Modüller arası ortak bileşenler: sesli dikte, duygu durumu, sosyal medya,
// konum, kayıt seçici / bağlantısı.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useRef, useState, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Building2, Briefcase, Crosshair, Facebook, Instagram, Linkedin, MapPin, Mic, Navigation, Target, Twitter, User, X } from 'lucide-react';
import { useDb } from '@/data/store';
import type { EntityRef, GeoPoint, Mood, SocialLinks } from '@/data/types';
import { MOODS } from '@/lib/constants';
import { cx, matches } from '@/lib/utils';
import { Field, useToast } from './ui';

// ---------------- Sesli dikte ----------------
type SR = { lang: string; continuous: boolean; interimResults: boolean; start: () => void; stop: () => void; onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const SpeechCtor = (): (new () => SR) | null => {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
export const dictationSupported = () => typeof window !== 'undefined' && !!SpeechCtor();

/** Mikrofon butonu: konuşulan Türkçe metni `onText` ile ekler. Desteklemeyen tarayıcıda görünmez. */
export function DictateButton({ onText, className }: { onText: (text: string) => void; className?: string }) {
  const [on, setOn] = useState(false);
  const rec = useRef<SR | null>(null);
  const toast = useToast();
  useEffect(() => () => rec.current?.stop(), []);
  if (!dictationSupported()) return null;
  const toggle = () => {
    if (on) { rec.current?.stop(); return; }
    const Ctor = SpeechCtor()!;
    const r = new Ctor();
    r.lang = 'tr-TR'; r.continuous = true; r.interimResults = false;
    r.onresult = (e) => {
      let txt = '';
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) txt += e.results[i][0].transcript;
      if (txt.trim()) onText(txt.trim());
    };
    r.onend = () => setOn(false);
    r.onerror = (e) => { setOn(false); if (e.error === 'not-allowed') toast('Mikrofon izni verilmedi.', 'error'); };
    rec.current = r;
    try { r.start(); setOn(true); } catch { setOn(false); }
  };
  return (
    <button type="button" className={cx('btn btn-sm dictate-btn', on ? 'btn-danger-ghost is-on' : 'btn-ghost', className)} onClick={toggle}
      title={on ? 'Dinlemeyi durdur' : 'Sesle yaz (Türkçe)'} aria-label={on ? 'Dinlemeyi durdur' : 'Sesle yaz'}>
      <Mic size={15} /> {on ? 'Dinleniyor…' : 'Sesle yaz'}
    </button>
  );
}

/** Mikrofon butonlu metin alanı. */
export function DictateTextarea({ value, onChange, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & { value: string; onChange: (v: string) => void }) {
  return (
    <div className="dictate-wrap">
      <textarea className="textarea" value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      <DictateButton onText={(t) => onChange(value ? `${value.replace(/\s+$/, '')} ${t}` : t)} />
    </div>
  );
}

// ---------------- Duygu durumu ----------------
export function MoodPicker({ value, onChange }: { value?: Mood; onChange: (m: Mood | undefined) => void }) {
  return (
    <div className="mood-picker" role="radiogroup" aria-label="İlgili kişinin tutumu">
      {MOODS.map((m) => (
        <button key={m.key} type="button" role="radio" aria-checked={value === m.key} className={cx('mood-opt', `mood-opt--${m.key}`, value === m.key && 'active')}
          onClick={() => onChange(value === m.key ? undefined : m.key)} title={m.label}>
          <span className="mood-opt__emoji">{m.emoji}</span><span>{m.label}</span>
        </button>
      ))}
    </div>
  );
}
export function MoodBadge({ mood, withLabel }: { mood?: Mood; withLabel?: boolean }) {
  const m = MOODS.find((x) => x.key === mood);
  if (!m) return null;
  return <span className={cx('mood-badge', `mood-badge--${m.key}`)} title={`Tutum: ${m.label}`}>{m.emoji}{withLabel && <span>{m.label}</span>}</span>;
}

// ---------------- Sosyal medya ----------------
const SOCIAL: { key: keyof SocialLinks; label: string; icon: ReactNode; base: string; placeholder: string }[] = [
  { key: 'linkedin', label: 'LinkedIn', icon: <Linkedin size={16} />, base: 'https://www.linkedin.com/in/', placeholder: 'linkedin.com/company/… veya profil adresi' },
  { key: 'instagram', label: 'Instagram', icon: <Instagram size={16} />, base: 'https://www.instagram.com/', placeholder: '@kullaniciadi veya adres' },
  { key: 'facebook', label: 'Facebook', icon: <Facebook size={16} />, base: 'https://www.facebook.com/', placeholder: 'facebook.com/… veya sayfa adı' },
  { key: 'x', label: 'X (Twitter)', icon: <Twitter size={16} />, base: 'https://x.com/', placeholder: '@kullaniciadi' },
];
/** Kullanıcı adı veya eksik adres girildiyse tam bağlantıya çevirir. */
export function socialUrl(key: keyof SocialLinks, v?: string): string | null {
  const s = v?.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^(www\.)?[a-z0-9-]+\.[a-z]{2,}\//i.test(s)) return `https://${s}`;
  return SOCIAL.find((x) => x.key === key)!.base + s.replace(/^@/, '');
}
export function SocialButtons({ social }: { social?: SocialLinks }) {
  const items = SOCIAL.map((s) => ({ ...s, url: socialUrl(s.key, social?.[s.key]) })).filter((s) => s.url);
  if (!items.length) return null;
  return (
    <div className="social-row">
      {items.map((s) => (
        <a key={s.key} href={s.url!} target="_blank" rel="noopener noreferrer" className={cx('social-btn', `social-btn--${s.key}`)} title={s.label} aria-label={s.label}>
          {s.icon}<span>{s.label}</span>
        </a>
      ))}
    </div>
  );
}
export function SocialFields({ value, onChange }: { value?: SocialLinks; onChange: (v: SocialLinks) => void }) {
  const v = value ?? {};
  return (
    <>
      {SOCIAL.slice(0, 3).map((s) => (
        <Field key={s.key} label={s.label}>
          <div className="input-icon">{s.icon}<input className="input" value={v[s.key] ?? ''} placeholder={s.placeholder} onChange={(e) => onChange({ ...v, [s.key]: e.target.value || undefined })} /></div>
        </Field>
      ))}
    </>
  );
}

// ---------------- Konum ----------------
/** Google Haritalar bağlantısından veya "40.12, 29.01" metninden koordinat çıkarır. */
export function parseLocation(s: string): GeoPoint | null {
  const t = s.trim();
  const pats = [/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, /^(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)$/];
  for (const p of pats) {
    const m = t.match(p);
    if (m) {
      const lat = parseFloat(m[1]); const lng = parseFloat(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
    }
  }
  return null;
}
export const fmtGeo = (g: GeoPoint) => `${g.lat.toFixed(5)}, ${g.lng.toFixed(5)}`;

/** Haritada göster bağlantısı: koordinat varsa onu, yoksa adresi kullanır. */
export function mapsUrl(o: { location?: GeoPoint; address?: string; district?: string; city?: string; companyName?: string }): string | null {
  if (o.location) return `https://www.google.com/maps/search/?api=1&query=${o.location.lat},${o.location.lng}`;
  const q = [o.companyName, o.address, o.district, o.city].filter(Boolean).join(', ');
  return o.address || o.district ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

export function LocationField({ value, onChange }: { value?: GeoPoint; onChange: (g: GeoPoint | undefined) => void }) {
  const [text, setText] = useState(value ? fmtGeo(value) : '');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { setText(value ? fmtGeo(value) : ''); }, [value?.lat, value?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = (s: string) => {
    if (!s.trim()) { onChange(undefined); return; }
    const g = parseLocation(s);
    if (g) { onChange(g); setText(fmtGeo(g)); } else toast('Konum okunamadı. Google Haritalar bağlantısını veya "40.12, 29.01" biçiminde koordinat yapıştırın.', 'error');
  };
  const here = () => {
    if (!navigator.geolocation) { toast('Tarayıcınız konum desteği vermiyor.', 'error'); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setBusy(false); const g = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }; onChange(g); setText(fmtGeo(g)); toast('Bulunduğunuz konum eklendi.'); },
      () => { setBusy(false); toast('Konum alınamadı. Tarayıcıda konum iznini kontrol edin.', 'error'); },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  return (
    <div className="location-field">
      <div className="input-icon"><MapPin size={16} />
        <input className="input" value={text} placeholder="Google Haritalar bağlantısı veya 38.4192, 27.1287" onChange={(e) => setText(e.target.value)} onBlur={(e) => commit(e.target.value)}
          onPaste={(e) => { const t = e.clipboardData.getData('text'); if (parseLocation(t)) { e.preventDefault(); commit(t); } }} />
      </div>
      <button type="button" className="btn btn-secondary" onClick={here} disabled={busy} title="Şu an bulunduğunuz konumu kaydet"><Crosshair size={15} /> {busy ? 'Alınıyor…' : 'Buradayım'}</button>
      {value && <a className="btn btn-ghost" href={mapsUrl({ location: value })!} target="_blank" rel="noopener noreferrer"><Navigation size={15} /> Haritada aç</a>}
      {value && <button type="button" className="btn btn-ghost btn-icon" onClick={() => { onChange(undefined); setText(''); }} aria-label="Konumu kaldır"><X size={15} /></button>}
    </div>
  );
}

// ---------------- Kayıt seçici / bağlantı ----------------
export interface EntityOption { ref: EntityRef; title: string; sub: string }

const ENTITY_ICON: Record<EntityRef['type'], ReactNode> = { customer: <Building2 size={14} />, lead: <Target size={14} />, contact: <User size={14} />, job: <Briefcase size={14} />, note: <BookOpen size={14} /> };
export const ENTITY_LABEL: Record<EntityRef['type'], string> = { customer: 'Müşteri', lead: 'Potansiyel', contact: 'Kişi', job: 'İş', note: 'Not' };
export const entityPath = (r: EntityRef) => ({ customer: `/customers/${r.id}`, lead: `/leads/${r.id}`, contact: `/contacts/${r.id}`, job: `/jobs/${r.id}`, note: `/notes?id=${r.id}` })[r.type];

/** Tüm müşteri / aday / kişi / iş seçeneklerini döndürür (aramalı seçiciler için). */
export function useEntityOptions(types: EntityRef['type'][]): EntityOption[] {
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const contacts = useDb((d) => d.contacts);
  const jobs = useDb((d) => d.jobs);
  return useMemo(() => {
    const out: EntityOption[] = [];
    if (types.includes('customer')) customers.forEach((c) => out.push({ ref: { type: 'customer', id: c.id }, title: c.companyName, sub: [c.city, c.contactName].filter(Boolean).join(' · ') }));
    if (types.includes('lead')) leads.forEach((l) => out.push({ ref: { type: 'lead', id: l.id }, title: l.companyName, sub: [l.leadCode, l.city, l.contactName].filter(Boolean).join(' · ') }));
    if (types.includes('contact')) contacts.forEach((c) => {
      const cur = c.employments.find((e) => e.current);
      out.push({ ref: { type: 'contact', id: c.id }, title: `${c.firstName} ${c.lastName}`.trim(), sub: [cur?.companyName, cur?.title].filter(Boolean).join(' · ') });
    });
    if (types.includes('job')) jobs.forEach((j) => out.push({ ref: { type: 'job', id: j.id }, title: `${j.code} · ${j.title}`, sub: j.type }));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customers, leads, contacts, jobs, types.join()]);
}

export function useEntityTitle(ref?: EntityRef): string | null {
  return useDb((d) => {
    if (!ref) return null;
    if (ref.type === 'customer') return d.customers.find((x) => x.id === ref.id)?.companyName ?? null;
    if (ref.type === 'lead') return d.leads.find((x) => x.id === ref.id)?.companyName ?? null;
    if (ref.type === 'contact') { const c = d.contacts.find((x) => x.id === ref.id); return c ? `${c.firstName} ${c.lastName}`.trim() : null; }
    if (ref.type === 'note') return d.notes.find((x) => x.id === ref.id)?.title ?? null;
    const j = d.jobs.find((x) => x.id === ref.id); return j ? `${j.code} · ${j.title}` : null;
  });
}

export function EntityLink({ refValue, showType }: { refValue?: EntityRef; showType?: boolean }) {
  const title = useEntityTitle(refValue);
  if (!refValue || !title) return <span className="subtle">—</span>;
  return (
    <Link to={entityPath(refValue)} className="entity-link" onClick={(e) => e.stopPropagation()}>
      {ENTITY_ICON[refValue.type]}<span>{title}</span>{showType && <span className="subtle"> · {ENTITY_LABEL[refValue.type]}</span>}
    </Link>
  );
}

/** Aramalı kayıt seçici (müşteri, aday, kişi, iş). */
export function EntityPicker({ value, onChange, types = ['customer', 'lead'], placeholder = 'Firma veya kişi ara…', disabled }: {
  value?: EntityRef; onChange: (r: EntityRef | undefined) => void; types?: EntityRef['type'][]; placeholder?: string; disabled?: boolean;
}) {
  const options = useEntityOptions(types);
  const title = useEntityTitle(value);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const results = useMemo(() => (q.trim() ? options.filter((o) => matches(q, o.title, o.sub)) : options).slice(0, 40), [q, options]);

  if (value && title) {
    return (
      <div className="entity-picked">
        {ENTITY_ICON[value.type]}<span className="strong">{title}</span><span className="subtle">{ENTITY_LABEL[value.type]}</span>
        {!disabled && <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => onChange(undefined)} aria-label="Bağlantıyı kaldır"><X size={14} /></button>}
      </div>
    );
  }
  return (
    <div className="entity-picker" ref={ref}>
      <input className="input" value={q} placeholder={placeholder} disabled={disabled} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} />
      {open && (
        <div className="entity-picker__list">
          {results.length === 0 && <div className="subtle" style={{ padding: 12 }}>Sonuç yok</div>}
          {results.map((o) => (
            <button type="button" key={`${o.ref.type}:${o.ref.id}`} className="entity-picker__item" onMouseDown={(e) => { e.preventDefault(); onChange(o.ref); setOpen(false); setQ(''); }}>
              {ENTITY_ICON[o.ref.type]}
              <span style={{ minWidth: 0 }}><div className="strong ellipsis">{o.title}</div><div className="subtle ellipsis">{ENTITY_LABEL[o.ref.type]}{o.sub ? ` · ${o.sub}` : ''}</div></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
