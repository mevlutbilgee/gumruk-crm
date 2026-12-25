import { useState } from 'react';
import { listHref } from '@/lib/hooks';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Award, Building2, ClipboardCheck, MapPinned, Package, PhoneCall, Save, TrendingUp } from 'lucide-react';
import { DictateTextarea, LocationField, MoodPicker, SocialFields } from '@/components/Extras';
import { actions, useDb, usePermissions } from '@/data/store';
import { CITIES, LEAD_FOLLOW_STATUSES, LEAD_PLANNING, LEAD_QUESTIONS, LEAD_SOURCES, LEAD_STAGES, SECTORS, STAGE_MAP } from '@/lib/constants';
import { addDays, today } from '@/lib/utils';
import type { Lead, LeadQuestionKey, LeadSource, LeadStage } from '@/data/types';
import { CertLookup, CertSummary, useCertHits } from '@/components/CertLookup';
import type { HolderFirm } from '@/lib/certRegistry';
import { EmptyState, Field, PageHeader, Segmented, useToast } from '@/components/ui';
import PackageLinesEditor, { type PackageLine } from '@/components/PackageLinesEditor';

type Form = Omit<Lead, 'id' | 'createdAt' | 'updatedAt' | 'interests' | 'tags'> & { tags: string };

export default function LeadForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = usePermissions();
  const existing = useDb((d) => d.leads.find((l) => l.id === id));
  const users = useDb((d) => d.users.filter((u) => u.active));
  const [form, setForm] = useState<Form>(() => existing ? { ...existing, certificates: existing.certificates ?? [], tags: existing.tags.join(', ') } : {
    leadCode: '', companyName: '', taxNumber: '', taxOffice: '', sector: SECTORS[0], contactName: '', contactTitle: '', email: '', phone: '', city: 'İstanbul', district: '',
    followStatus: 'Takipte', planning: '', reference: '', lastContactDate: today(), lastMeetingDate: '', profile: {},
    source: 'website', stage: 'new', probability: 10, expectedCloseDate: addDays(today(), 30), ownerId: user?.id ?? '', tags: '', certificates: [], notes: '',
  });
  const [lines, setLines] = useState<PackageLine[]>(() => (existing?.interests ?? []).map((i, k) => ({ key: String(k), ...i })));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const inDiibList = useCertHits(form.taxNumber, form.companyName).hits.some((h) => h.cert.code === 'DIIB');

  if (id && !existing) return <div className="card"><EmptyState title="Aday bulunamadı" /></div>;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  /** Bakanlık listesindeki firma bilgileriyle boş alanları doldurur */
  const fillFromList = (h: HolderFirm) => {
    setForm((f) => ({
      ...f, companyName: f.companyName.trim() || h.name, taxOffice: f.taxOffice || h.taxOffice, address: f.address || h.address,
      city: (!existing && h.city) || f.city, sector: (!existing && h.sector) || f.sector,
    }));
    toast('Boş alanlar listeden dolduruldu.');
  };
  // Vergi no değiştiyse eski firmanın sertifikaları taşınmaz
  const setTax = (v: string) => setForm((f) => ({ ...f, taxNumber: v, certificates: !existing || (existing.taxNumber && existing.taxNumber !== v) ? [] : existing.certificates ?? [] }));

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!form.companyName.trim()) e.companyName = 'Firma adı zorunludur.';
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Geçerli bir e-posta girin.';
    if (form.taxNumber && !/^\d{10,11}$/.test(form.taxNumber)) e.taxNumber = 'Vergi no 10, TCKN 11 haneli olmalıdır.';
    if (form.stage === 'lost' && !form.lostReason?.trim()) e.lostReason = 'Kaybedilme nedenini girin.';
    setErrors(e);
    if (Object.keys(e).length) { toast('Lütfen işaretli alanları kontrol edin.', 'error'); return; }
    const opt = (v?: string) => (v && v.trim() ? v.trim() : undefined);
    const saved = actions.saveLead({
      ...form, id: existing?.id,
      leadCode: opt(form.leadCode), district: opt(form.district), followStatus: opt(form.followStatus), planning: opt(form.planning),
      taxNumber: opt(form.taxNumber), taxOffice: opt(form.taxOffice), address: opt(form.address), website: opt(form.website),
      reference: opt(form.reference), lastContactDate: opt(form.lastContactDate), lastMeetingDate: opt(form.lastMeetingDate),
      tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      interests: lines.map((l) => ({ packageId: l.packageId, billingCycle: l.billingCycle, discountType: l.discountType, discountValue: l.discountValue || 0 })),
    });
    toast(existing ? 'Aday güncellendi.' : 'Potansiyel müşteri kaydedildi.');
    navigate(`/leads/${saved.id}`);
  };

  return (
    <form onSubmit={submit}>
      <PageHeader
        back={existing ? { to: `/leads/${existing.id}`, label: existing.companyName } : { to: listHref('/leads'), label: 'Potansiyel Müşteriler' }}
        crumbs={<><Link to={listHref('/leads')}>Potansiyel Müşteriler</Link> / <span>{existing?.companyName ?? 'Yeni'}</span></>}
        title={existing ? 'Adayı Düzenle' : 'Yeni Potansiyel Müşteri'}
        description="Henüz hizmet almayan firmaları kaydedin, ilgilendikleri paketleri ve teklif indirimlerini belirleyin."
        actions={<>
          <button type="button" className="btn btn-secondary" onClick={() => navigate(-1)}>Vazgeç</button>
          <button type="submit" className="btn btn-primary"><Save size={16} /> Kaydet</button>
        </>}
      />
      <div className="card">
        <div className="form-section">
          <div className="form-section__title"><Building2 size={16} /> Firma & İletişim</div>
          <div className="form-section__desc">Vergi numarasını yazın; firmanın sahip olduğu sertifikalar yüklü bakanlık listelerinden otomatik bulunur.</div>
          <div className="form-grid-3">
            <Field label="Vergi no / TCKN" error={errors.taxNumber}>
              <input className={`input ${errors.taxNumber ? 'invalid' : ''}`} inputMode="numeric" maxLength={11} autoFocus={!existing} value={form.taxNumber ?? ''} onChange={(e) => setTax(e.target.value.replace(/\D/g, ''))} placeholder="10 haneli VKN" />
            </Field>
            <Field label="Vergi dairesi"><input className="input" value={form.taxOffice ?? ''} onChange={(e) => set('taxOffice', e.target.value)} /></Field>
            <CertLookup taxNumber={form.taxNumber} companyName={form.companyName} selfId={existing?.id} onFill={fillFromList} />
            <Field label="Müşteri ID" hint="İsteğe bağlı, kendi numaranız"><input className="input" value={form.leadCode ?? ''} onChange={(e) => set('leadCode', e.target.value)} placeholder="PM-0101" /></Field>
            <Field label="Firma adı" required error={errors.companyName} className="span-2">
              <input className={`input ${errors.companyName ? 'invalid' : ''}`} value={form.companyName} onChange={(e) => set('companyName', e.target.value)} />
            </Field>
            <Field label="Sektör">
              <select className="select" value={form.sector} onChange={(e) => set('sector', e.target.value)}>
                {!SECTORS.includes(form.sector) && <option value={form.sector}>{form.sector || '—'}</option>}
                {SECTORS.map((s) => <option key={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="İl">
              <select className="select" value={form.city} onChange={(e) => set('city', e.target.value)}>
                {!CITIES.includes(form.city) && <option value={form.city}>{form.city || '—'}</option>}
                {CITIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="İlçe"><input className="input" value={form.district ?? ''} onChange={(e) => set('district', e.target.value)} placeholder="Örn. Çiğli" /></Field>
            <Field label="Adres" className="span-2"><input className="input" value={form.address ?? ''} onChange={(e) => set('address', e.target.value)} placeholder="Mahalle, cadde, no" /></Field>
            <Field label="Web sitesi"><input className="input" value={form.website ?? ''} onChange={(e) => set('website', e.target.value)} placeholder="www.firma.com.tr" /></Field>
            <Field label="İlgili kişi"><input className="input" value={form.contactName} onChange={(e) => set('contactName', e.target.value)} /></Field>
            <Field label="Ünvan"><input className="input" value={form.contactTitle ?? ''} onChange={(e) => set('contactTitle', e.target.value)} /></Field>
            <Field label="Telefon"><input className="input" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
            <Field label="E-posta" error={errors.email}>
              <input className="input" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
              <label className="check" style={{ marginTop: 6, fontSize: 12.5 }}><input type="checkbox" checked={!!form.emailOptOut} onChange={(e) => set('emailOptOut', e.target.checked)} /> Toplu bilgilendirme e-postası almak istemiyor</label>
            </Field>
            <Field label="İlgili kişinin tutumu" hint="Son görüşmedeki genel izlenim" className="span-2"><MoodPicker value={form.mood} onChange={(m) => set('mood', m)} /></Field>
            <Field label="Referans kişi/kaynak"><input className="input" value={form.reference ?? ''} onChange={(e) => set('reference', e.target.value)} placeholder="Örn. Fuar, Ahmet Bey" /></Field>
            <Field label="Kaynak türü">
              <select className="select" value={form.source} onChange={(e) => set('source', e.target.value as LeadSource)}>
                {Object.entries(LEAD_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          </div>
        </div>

        <div className="form-section">
          <div className="form-section__title"><MapPinned size={16} /> Konum & Sosyal Medya</div>
          <div className="form-section__desc">Haritada göstermek ve rota planlamak için konum; firmanın sosyal medya hesapları. Google Haritalar bağlantısını yapıştırabilir veya ziyaretteyken “Buradayım” ile anlık konumu kaydedebilirsiniz.</div>
          <div className="form-grid-3">
            <Field label="Konum" className="span-3"><LocationField value={form.location} onChange={(g) => set('location', g)} /></Field>
            <SocialFields value={form.social} onChange={(v) => set('social', v)} />
          </div>
        </div>

        <div className="form-section">
          <div className="form-section__title"><PhoneCall size={16} /> Takip</div>
          <div className="form-section__desc">Adayın durumu, bir sonraki adım ve son iletişim tarihleri.</div>
          <div className="form-grid-3">
            <Field label="Durum">
              <input className="input" list="lead-follow" value={form.followStatus ?? ''} onChange={(e) => set('followStatus', e.target.value)} />
              <datalist id="lead-follow">{LEAD_FOLLOW_STATUSES.map((x) => <option key={x} value={x} />)}</datalist>
            </Field>
            <Field label="Planlama" className="span-2">
              <input className="input" list="lead-plan" value={form.planning ?? ''} onChange={(e) => set('planning', e.target.value)} placeholder="Örn. Aranacak, Ziyaret edilecek" />
              <datalist id="lead-plan">{LEAD_PLANNING.map((x) => <option key={x} value={x} />)}</datalist>
            </Field>
            <Field label="Son iletişim tarihi"><input type="date" className="input" value={form.lastContactDate ?? ''} onChange={(e) => set('lastContactDate', e.target.value)} /></Field>
            <Field label="Son görüşme tarihi"><input type="date" className="input" value={form.lastMeetingDate ?? ''} onChange={(e) => set('lastMeetingDate', e.target.value)} /></Field>
          </div>
        </div>

        <div className="form-section">
          <div className="form-section__title"><TrendingUp size={16} /> Satış Süreci</div>
          <div className="form-section__desc">Huni aşaması, kapanma olasılığı ve sorumlu temsilci.</div>
          <div className="form-grid-3">
            <Field label="Aşama">
              <select className="select" value={form.stage} onChange={(e) => { const s = e.target.value as LeadStage; setForm((f) => ({ ...f, stage: s, probability: STAGE_MAP[s].probability })); }}>
                {LEAD_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </Field>
            <Field label={`Kazanma olasılığı: %${form.probability}`}>
              <input type="range" min={0} max={100} step={5} value={form.probability} onChange={(e) => set('probability', Number(e.target.value))} style={{ accentColor: 'var(--primary)', height: 36 }} />
            </Field>
            <Field label="Tahmini kapanış">
              <input type="date" className="input" value={form.expectedCloseDate ?? ''} onChange={(e) => set('expectedCloseDate', e.target.value)} />
            </Field>
            <Field label="Sorumlu temsilci">
              <select className="select" value={form.ownerId} onChange={(e) => set('ownerId', e.target.value)}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
            </Field>
            <Field label="Etiketler" hint="Virgülle ayırın" className="span-2"><input className="input" value={form.tags} onChange={(e) => set('tags', e.target.value)} /></Field>
            {form.stage === 'lost' && (
              <Field label="Kaybedilme nedeni" required error={errors.lostReason} className="span-3">
                <input className="input" value={form.lostReason ?? ''} onChange={(e) => set('lostReason', e.target.value)} />
              </Field>
            )}
          </div>
        </div>

        <div className="form-section">
          <div className="form-section__title"><ClipboardCheck size={16} /> Ön Değerlendirme</div>
          <div className="form-section__desc">Firmanın dış ticaret profili. Bilinmeyenleri boş bırakın.</div>
          <div className="qa-grid">
            {LEAD_QUESTIONS.map((q) => {
              const v = form.profile?.[q.key] ?? (q.key === 'hasDiib' && inDiibList ? true : undefined);
              return (
                <div key={q.key} className="qa-item">
                  <span>{q.label}</span>
                  <Segmented value={v === true ? 'y' : v === false ? 'n' : ''} onChange={(x) => setForm((f) => {
                    const profile: Partial<Record<LeadQuestionKey, boolean>> = { ...f.profile };
                    if (x === '') delete profile[q.key]; else profile[q.key] = x === 'y';
                    return { ...f, profile };
                  })} options={[{ value: 'y', label: 'Evet' }, { value: 'n', label: 'Hayır' }, { value: '', label: '—' }]} />
                </div>
              );
            })}
          </div>
        </div>

        <div className="form-section">
          <div className="form-section__title"><Package size={16} /> İlgilendiği Hizmetler & Teklif</div>
          <div className="form-section__desc">İlgilendiği hizmetleri işaretleyin; birden fazla seçilebilir. Müşteriye dönüştürüldüğünde bu satırlar aboneliğe çevrilir.</div>
          <PackageLinesEditor lines={lines} onChange={setLines} />
        </div>

        <div className="form-section">
          <div className="form-section__title"><Award size={16} /> Adayın Sahip Olduğu Sertifikalar</div>
          <div className="form-section__desc">Elle girilmez; vergi numarasına göre bakanlık listelerinden gelir. İlgilendiği hizmetlerden ayrıdır, müşteriye dönüştürüldüğünde aktarılır.</div>
          <CertSummary taxNumber={form.taxNumber} companyName={form.companyName} marked={form.certificates} onRemove={(c) => set('certificates', form.certificates.filter((x) => x !== c))} />
        </div>

        <div className="form-section">
          <Field label="Notlar"><DictateTextarea value={form.notes ?? ''} onChange={(v) => set('notes', v)} /></Field>
        </div>
      </div>
    </form>
  );
}
