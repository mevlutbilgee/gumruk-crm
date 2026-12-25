import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Award, Building2, Pencil, Plus, ShieldCheck, Target, Trash2 } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import type { CertificateDef } from '@/data/types';
import { CERT_GROUPS } from '@/lib/constants';
import { Badge, Field, Modal, PageHeader, StatCard, useConfirm, useToast } from '@/components/ui';
import CertificateAnalysis from '@/components/CertificateAnalysis';
import { ExcelMenu } from '@/components/ExcelMenu';
import { renameHolders, saveHolders, useRegistry } from '@/lib/certRegistry';

const EMPTY: CertificateDef = { code: '', short: '', name: '', group: 'Gümrük', color: '#2563eb', description: '' };

export default function Certificates() {
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const certs = useDb((d) => d.certificates);
  const [edit, setEdit] = useState<{ def: CertificateDef; old?: string } | null>(null);
  const registry = useRegistry();
  const canEdit = can('certificates.manage');
  const s = useMemo(() => {
    const has = (x: { certificates?: string[] }) => (x.certificates ?? []).length > 0;
    const certified = customers.filter(has).length;
    const openLeads = leads.filter((l) => !l.convertedCustomerId);
    const top = certs.map((c) => ({ c, n: customers.filter((x) => (x.certificates ?? []).includes(c.code)).length })).sort((a, b) => b.n - a.n)[0];
    const yys = customers.filter((x) => (x.certificates ?? []).includes('YYS')).length;
    const avg = customers.length ? customers.reduce((a, x) => a + (x.certificates ?? []).length, 0) / customers.length : 0;
    return { certified, rate: customers.length ? Math.round((certified / customers.length) * 100) : 0, top, yys, leadCertified: openLeads.filter(has).length, openLeads: openLeads.length, avg };
  }, [customers, leads, certs]);
  const usage = (code: string) => customers.filter((x) => x.certificates?.includes(code)).length + leads.filter((x) => x.certificates?.includes(code)).length;
  const remove = async (c: CertificateDef) => {
    const n = usage(c.code);
    const held = registry?.[c.code]?.length ?? 0;
    if (!(await confirm({ title: `${c.short} silinsin mi?`, message: [n ? `${n} CRM firmasında işaretli; silinirse bu firmalardan da kaldırılır.` : 'Bu sertifika tanımı silinecek.', held ? `Sertifikalı firma listesindeki ${held.toLocaleString('tr-TR')} belge kaydı da silinir.` : ''].filter(Boolean).join(' '), confirmText: 'Sil', danger: true }))) return;
    try { if (held) await saveHolders(c.code, []); } catch { toast('Firma listesi silinemedi; sertifika silinmedi.', 'error'); return; }
    actions.deleteCertificate(c.code);
    toast('Sertifika silindi.');
  };

  return (
    <>
      <PageHeader title="Sertifikalar" description="Müşteri ve potansiyel müşterilerin sahip olduğu gümrük statüleri, kalite ve ürün belgeleri."
        actions={<>
          <ExcelMenu sheet="certificates" />
          {canEdit && <button className="btn btn-primary" onClick={() => setEdit({ def: { ...EMPTY } })}><Plus size={16} /> Yeni sertifika</button>}
        </>} />
      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <StatCard label="Sertifikalı müşteri" value={`${s.certified} / ${customers.length}`} icon={<Building2 size={18} />} meta={`%${s.rate} · firma başına ort. ${s.avg.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} belge`} />
        <StatCard label="En yaygın sertifika" value={s.top?.c.short ?? '—'} icon={<Award size={18} />} tone="success" meta={s.top ? `${s.top.n} müşteride` : undefined} />
        <StatCard label="YYS (AEO) sahibi müşteri" value={s.yys} icon={<ShieldCheck size={18} />} tone="info" meta="Yetkilendirilmiş Yükümlü" />
        <StatCard label="Sertifikalı potansiyel" value={`${s.leadCertified} / ${s.openLeads}`} icon={<Target size={18} />} tone="purple" meta="Açık adaylar" />
      </div>
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card__head"><h3>Sertifika tanımları</h3><span className="subtle">{certs.length} tanım · firma listesini görmek ve Excel'den yüklemek için “Firmalar”a tıklayın</span></div>
        <div>
          {certs.map((c) => (
            <div key={c.code} className="cert-row">
              <span className="cert-dot" style={{ background: c.color }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="strong"><Link to={`/certificates/${encodeURIComponent(c.code)}`}>{c.short}</Link> <span className="subtle num">· {c.code}</span> <Badge>{c.group}</Badge></div>
                <div className="subtle ellipsis">{c.name}{c.description ? ` — ${c.description}` : ''}</div>
              </div>
              <span className="subtle nowrap cert-row__n">CRM'de {usage(c.code)} · listede {(registry?.[c.code]?.length ?? 0).toLocaleString('tr-TR')} belge</span>
              <Link to={`/certificates/${encodeURIComponent(c.code)}`} className="btn btn-secondary btn-sm"><Building2 size={14} /> Firmalar</Link>
              {canEdit && <>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEdit({ def: { ...c }, old: c.code })} aria-label="Düzenle"><Pencil size={15} /></button>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => void remove(c)} aria-label="Sil"><Trash2 size={15} /></button>
              </>}
            </div>
          ))}
        </div>
      </div>
      <CertificateAnalysis key={certs.map((c) => `${c.code}:${c.short}:${c.color}`).join('|')} />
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
        <Field label="Kod" required hint={value?.old ? 'Kod değişirse firmalardaki işaret de güncellenir.' : 'Kısa ve benzersiz, örn. ISO45001'}><input className="input" value={f.code} onChange={(e) => set('code', e.target.value.toLocaleUpperCase('tr-TR').replace(/\s+/g, ''))} autoFocus /></Field>
        <Field label="Kısa ad" required><input className="input" value={f.short} onChange={(e) => set('short', e.target.value)} placeholder="Örn. ISO 45001" /></Field>
        <Field label="Tam adı" className="span-2"><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Örn. ISO 45001 İş Sağlığı ve Güvenliği" /></Field>
        <Field label="Grup"><input className="input" list="cert-groups" value={f.group} onChange={(e) => set('group', e.target.value)} /><datalist id="cert-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></Field>
        <Field label="Renk"><input type="color" className="input" style={{ padding: 4, height: 38 }} value={f.color} onChange={(e) => set('color', e.target.value)} /></Field>
        <Field label="Açıklama" className="span-2"><textarea className="textarea" rows={3} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
