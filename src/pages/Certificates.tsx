import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Award, Building2, ExternalLink, Pencil, Plus, Target, Trash2, Upload, Users } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import type { CertificateDef } from '@/data/types';
import { CERT_GROUPS, MINISTRY_LIST_URL } from '@/lib/constants';
import { Field, Modal, PageHeader, StatCard, useConfirm, useToast } from '@/components/ui';
import { ExcelMenu, ImportModal, sheetByKey } from '@/components/ExcelMenu';
import { applyHolderList } from './CertificateFirms';
import { certFirms, countFirms, planMinistryBook, renameHolders, saveHolders, useRegistry } from '@/lib/certRegistry';

const EMPTY: CertificateDef = { code: '', short: '', name: '', group: 'Gümrük', color: '#2563eb', description: '' };

/** Yalnızca pencere başlığı ve açıklaması için; plan bookPlan ile yapılır */
const HOLDERS = { ...sheetByKey('certHolders'), hint: 'YYS, İzinli Gönderici gibi ayrı yayımlanan listeleri ilgili sertifikanın kendi sayfasından yükleyin.' };
const num = (n: number) => n.toLocaleString('tr-TR');
const sum = (n?: { potential: number; lead: number; customer: number }) => (n ? n.potential + n.lead + n.customer : 0);

export default function Certificates() {
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const certs = useDb((d) => d.certificates);
  const [edit, setEdit] = useState<{ def: CertificateDef; old?: string } | null>(null);
  const registry = useRegistry();
  const [importing, setImporting] = useState(false);
  const canEdit = can('certificates.manage');
  const [params] = useSearchParams();
  const { counts, totals } = useMemo(() => {
    const seen = { potential: new Set<string>(), lead: new Set<string>(), customer: new Set<string>() };
    const counts = new Map(certs.map((c) => {
      const firms = certFirms(registry?.[c.code] ?? [], customers, leads, c.code);
      firms.forEach((f) => seen[f.status].add(f.crm?.id ?? f.key));
      return [c.code, countFirms(firms)] as const;
    }));
    return { counts, totals: { potential: seen.potential.size, lead: seen.lead.size, customer: seen.customer.size } };
  }, [certs, customers, leads, registry]);
  const top = [...certs].sort((a, b) => sum(counts.get(b.code)) - sum(counts.get(a.code)))[0];
  const usage = (code: string) => customers.filter((x) => x.certificates?.includes(code)).length + leads.filter((x) => x.certificates?.includes(code)).length;
  const remove = async (c: CertificateDef) => {
    const n = usage(c.code);
    const held = registry?.[c.code]?.length ?? 0;
    if (!(await confirm({ title: `${c.short} silinsin mi?`, message: [n ? `${n} CRM firmasında işaretli; silinirse bu firmalardan da kaldırılır.` : 'Bu sertifika tanımı silinecek.', held ? `Sertifikalı firma listesindeki ${held.toLocaleString('tr-TR')} belge kaydı da silinir.` : ''].filter(Boolean).join(' '), confirmText: 'Sil', danger: true }))) return;
    try { if (held) await saveHolders(c.code, []); } catch { toast('Firma listesi silinemedi; sertifika silinmedi.', 'error'); return; }
    actions.deleteCertificate(c.code);
    toast('Sertifika silindi.');
  };

  // Eski bağlantılar (?cert=KOD) firma listesine gider
  const old = params.get('cert');
  if (old && certs.some((c) => c.code === old)) return <Navigate to={`/certificates/${encodeURIComponent(old)}`} replace />;

  return (
    <>
      <PageHeader title="Sertifikalar" description="Firmaların sahip olduğu belgeler. Bu belgelere sahip firmalar hizmetlerimiz için potansiyel müşteridir; bizim verdiğimiz hizmetler Hizmet Paketleri sayfasındadır."
        actions={<>
          <ExcelMenu sheet="certificates" />
          {canEdit && <button className="btn btn-secondary" onClick={() => setEdit({ def: { ...EMPTY } })}><Plus size={16} /> Yeni sertifika</button>}
          {canEdit && <button className="btn btn-primary" onClick={() => setImporting(true)}><Upload size={16} /> Bakanlık listesi yükle</button>}
        </>} />
      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <StatCard label="Potansiyel firma" value={num(totals.potential)} icon={<Target size={18} />} tone="warning" meta="Listelerden, henüz takipte değil" />
        <StatCard label="Takipteki aday" value={num(totals.lead)} icon={<Users size={18} />} tone="purple" meta="Sertifika sahibi adaylar" />
        <StatCard label="Müşteri" value={`${num(totals.customer)} / ${num(customers.length)}`} icon={<Building2 size={18} />} meta="En az bir sertifikası olan" />
        <StatCard label="En yaygın sertifika" value={top && sum(counts.get(top.code)) ? top.short : '—'} icon={<Award size={18} />} tone="success" meta={top ? `${num(sum(counts.get(top.code)))} firmada` : undefined} />
      </div>
      <div className="card">
        <div className="card__head"><div><h3>Sertifikalar ve sahip firmalar</h3><div className="subtle">Bakanlık her ay D1, D3 ve H1 belgelerini tek dosyada yayımlar; “Bakanlık listesi yükle” ile olduğu gibi yükleyin, sistem ilgili sertifikalara dağıtır.</div></div>
          <a className="btn btn-ghost btn-sm" href={MINISTRY_LIST_URL} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Bakanlık sayfası</a></div>
        <div className="cert-grid">
          {certs.map((c) => {
            const n = counts.get(c.code)!;
            return (
              <div key={c.code} className="cert-tile" style={{ ['--cert' as string]: c.color }} title={c.description}>
                <span className="cert-tile__top">
                  <span className="cert-tile__icon"><Award size={16} /></span>
                  {canEdit && <span className="cert-tile__tools">
                    <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEdit({ def: { ...c }, old: c.code })} aria-label={`${c.short} düzenle`}><Pencil size={14} /></button>
                    <button className="btn btn-ghost btn-icon btn-sm" onClick={() => void remove(c)} aria-label={`${c.short} sil`}><Trash2 size={14} /></button>
                  </span>}
                </span>
                <span className="cert-tile__group">{c.group}</span>
                <Link className="cert-tile__name cert-tile__link" to={`/certificates/${encodeURIComponent(c.code)}`}>{c.short}</Link>
                <span className="cert-tile__full">{c.name}</span>
                <span className="cert-tile__count"><b>{num(n.potential)}</b> potansiyel</span>
                <span className="cert-tile__count"><b>{num(n.lead)}</b> aday · <b>{num(n.customer)}</b> müşteri</span>
              </div>
            );
          })}
        </div>
      </div>
      <ImportModal open={importing} onClose={() => setImporting(false)} defs={[HOLDERS]} bookPlan={(book) => planMinistryBook(book, undefined, applyHolderList)} title="Bakanlık listesi yükle"
        subtitle="Mevcut firmalar kalır ve tekrar açılmaz; yalnızca yeni belgeler ve firmalar eklenir, iptal edilen belgeler işaretlenir. Satırlar belge numarasındaki D1 / D3 / H1 koduna göre ilgili sertifikaya dağıtılır." />
      <CertModal value={edit} onClose={() => setEdit(null)} groups={[...new Set([...CERT_GROUPS, ...certs.map((c) => c.group)])]} />
    </>
  );
}

function CertModal({ value, onClose, groups }: { value: { def: CertificateDef; old?: string } | null; onClose: () => void; groups: string[] }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [f, setF] = useState<CertificateDef>(EMPTY);
  const [key, setKey] = useState<unknown>(null);
  if (value !== key) { setKey(value); if (value) setF(value.def); }
  const set = <K extends keyof CertificateDef>(k: K, v: CertificateDef[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = () => {
    const r = actions.saveCertificate(f, value?.old);
    if (!r.ok) { toast(r.error ?? 'Kaydedilemedi.', 'error'); return; }
    toast(value?.old ? 'Sertifika güncellendi.' : 'Sertifika eklendi. Şimdi bu sertifikaya sahip firmaları Excel ile yükleyebilirsiniz.');
    const code = f.code.trim();
    if (value?.old) void renameHolders(value.old, code).catch(() => toast('Firma listesi yeni koda taşınamadı.', 'error'));
    onClose();
    if (value && !value.old) navigate(`/certificates/${encodeURIComponent(code)}`);
  };
  return (
    <Modal open={!!value} onClose={onClose} title={value?.old ? 'Sertifikayı düzenle' : 'Yeni sertifika'}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Kaydet</button></>}>
      <div className="form-grid">
        <Field label="Kod" required hint={value?.old ? 'Kod değişirse firmalardaki işaret de güncellenir.' : 'Kısa ve benzersiz, örn. TAREKS'}><input className="input" value={f.code} onChange={(e) => set('code', e.target.value.toLocaleUpperCase('tr-TR').replace(/\s+/g, ''))} autoFocus /></Field>
        <Field label="Kısa ad" required><input className="input" value={f.short} onChange={(e) => set('short', e.target.value)} placeholder="Örn. TAREKS" /></Field>
        <Field label="Tam adı" className="span-2"><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Belgenin tam adı" /></Field>
        <Field label="Grup"><input className="input" list="cert-groups" value={f.group} onChange={(e) => set('group', e.target.value)} /><datalist id="cert-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></Field>
        <Field label="Renk"><input type="color" className="input" style={{ padding: 4, height: 38 }} value={f.color} onChange={(e) => set('color', e.target.value)} /></Field>
        <Field label="Açıklama" className="span-2"><textarea className="textarea" rows={3} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
