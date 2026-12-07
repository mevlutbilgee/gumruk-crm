import { useMemo } from 'react';
import { Award, Building2, ShieldCheck, Target } from 'lucide-react';
import { useDb } from '@/data/store';
import { CERTIFICATES } from '@/lib/constants';
import { PageHeader, StatCard } from '@/components/ui';
import CertificateAnalysis from '@/components/CertificateAnalysis';

export default function Certificates() {
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const s = useMemo(() => {
    const has = (x: { certificates?: string[] }) => (x.certificates ?? []).length > 0;
    const certified = customers.filter(has).length;
    const openLeads = leads.filter((l) => !l.convertedCustomerId);
    const top = CERTIFICATES.map((c) => ({ c, n: customers.filter((x) => (x.certificates ?? []).includes(c.code)).length })).sort((a, b) => b.n - a.n)[0];
    const yys = customers.filter((x) => (x.certificates ?? []).includes('YYS')).length;
    const avg = customers.length ? customers.reduce((a, x) => a + (x.certificates ?? []).length, 0) / customers.length : 0;
    return { certified, rate: customers.length ? Math.round((certified / customers.length) * 100) : 0, top, yys, leadCertified: openLeads.filter(has).length, openLeads: openLeads.length, avg };
  }, [customers, leads]);

  return (
    <>
      <PageHeader title="Sertifikalar" description="Müşteri ve potansiyel müşterilerin sahip olduğu gümrük statüleri, kalite ve ürün belgeleri." />
      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <StatCard label="Sertifikalı müşteri" value={`${s.certified} / ${customers.length}`} icon={<Building2 size={18} />} meta={`%${s.rate} · firma başına ort. ${s.avg.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} belge`} />
        <StatCard label="En yaygın sertifika" value={s.top?.c.short ?? '—'} icon={<Award size={18} />} tone="success" meta={s.top ? `${s.top.n} müşteride` : undefined} />
        <StatCard label="YYS (AEO) sahibi müşteri" value={s.yys} icon={<ShieldCheck size={18} />} tone="info" meta="Yetkilendirilmiş Yükümlü" />
        <StatCard label="Sertifikalı potansiyel" value={`${s.leadCertified} / ${s.openLeads}`} icon={<Target size={18} />} tone="purple" meta="Açık adaylar" />
      </div>
      <CertificateAnalysis />
    </>
  );
}
