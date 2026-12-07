import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Award, Download, Search, X } from 'lucide-react';
import { useDb, usePermissions } from '@/data/store';
import { CERTIFICATES, CERT_MAP, CUSTOMER_STATUS, STAGE_MAP } from '@/lib/constants';
import { cx, downloadCSV, fmtMoney, matches, monthlyValue } from '@/lib/utils';
import { Avatar, Badge, CertBadges, EmptyState, PackagePill, Segmented, SortTh, useSort } from '@/components/ui';
import { leadValue } from '@/pages/Leads';

type Holder = {
  id: string; kind: 'customer' | 'lead'; name: string; contact: string; city: string; sector: string;
  certificates: string[]; packageIds: string[]; value: number; statusLabel: string; tone: Parameters<typeof Badge>[0]['tone']; to: string;
};

/** Raporlar → Sertifika Analizi: sertifika kartları ve seçilen sertifikaya sahip firmaların listesi. */
export default function CertificateAnalysis() {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const packages = useDb((d) => d.packages);
  const pkgMap = useMemo(() => new Map(packages.map((p) => [p.id, p])), [packages]);
  const selected = params.get('cert') && CERT_MAP[params.get('cert')!] ? params.get('cert')! : '';
  const [kind, setKind] = useState<'all' | 'customer' | 'lead'>('all');
  const [q, setQ] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  // Rozetten (?cert=…) gelindiyse sahipler listesine kaydır
  const initial = useRef(selected);
  useEffect(() => {
    if (initial.current) setTimeout(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  }, []);

  const holders: Holder[] = useMemo(() => [
    ...customers.map((c): Holder => ({
      id: c.id, kind: 'customer', name: c.companyName, contact: c.contactName, city: c.city, sector: c.sector,
      certificates: c.certificates ?? [], packageIds: c.subscriptions.filter((s) => s.active).map((s) => s.packageId),
      value: c.subscriptions.reduce((a, s) => a + monthlyValue(s), 0) * 12,
      statusLabel: CUSTOMER_STATUS[c.status].label, tone: CUSTOMER_STATUS[c.status].tone, to: `/customers/${c.id}`,
    })),
    ...leads.filter((l) => !l.convertedCustomerId).map((l): Holder => ({
      id: l.id, kind: 'lead', name: l.companyName, contact: l.contactName, city: l.city, sector: l.sector,
      certificates: l.certificates ?? [], packageIds: l.interests.map((i) => i.packageId), value: leadValue(l, pkgMap),
      statusLabel: STAGE_MAP[l.stage].label, tone: STAGE_MAP[l.stage].tone, to: `/leads/${l.id}`,
    })),
  ], [customers, leads, pkgMap]);

  const counts = useMemo(() => Object.fromEntries(CERTIFICATES.map((c) => {
    const hs = holders.filter((h) => h.certificates.includes(c.code));
    return [c.code, { customers: hs.filter((h) => h.kind === 'customer').length, leads: hs.filter((h) => h.kind === 'lead').length }];
  })), [holders]);
  const withAny = holders.filter((h) => h.kind === 'customer' && h.certificates.length > 0).length;
  const custTotal = customers.length || 1;

  const list = useMemo(() => holders.filter((h) =>
    h.certificates.includes(selected) && (kind === 'all' || h.kind === kind) && matches(q, h.name, h.contact, h.city, h.sector)),
  [holders, selected, kind, q]);
  const { sorted, sort, toggle } = useSort(list, { key: 'name', dir: 'asc' }, {
    name: (h) => h.name, city: (h) => h.city, sector: (h) => h.sector, value: (h) => h.value, kind: (h) => h.kind,
  });

  const choose = (code: string) => {
    const next = new URLSearchParams(params);
    if (code && code !== selected) next.set('cert', code); else next.delete('cert');
    setParams(next, { replace: true, preventScrollReset: true });
    if (code && code !== selected) setTimeout(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const cert = selected ? CERT_MAP[selected] : null;
  const exportCsv = () => cert && downloadCSV(`sertifika-${cert.code.toLowerCase()}.csv`, [
    ['Firma', 'Tür', 'Durum / Aşama', 'Yetkili', 'Şehir', 'Sektör', 'Paketler', 'Tüm Sertifikalar', 'Yıllık Değer (TL)'],
    ...sorted.map((h) => [h.name, h.kind === 'customer' ? 'Müşteri' : 'Potansiyel', h.statusLabel, h.contact, h.city, h.sector,
      h.packageIds.map((p) => pkgMap.get(p)?.code).join(', '), h.certificates.join(', '), Math.round(h.value)]),
  ]);

  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <div className="card__head">
        <div>
          <h3>Sertifika Dağılımı</h3>
          <div className="subtle">Müşterilerin %{Math.round((withAny / custTotal) * 100)}’i en az bir sertifikaya sahip · bir sertifikaya tıklayın, sahip olan firmalar listelensin</div>
        </div>
      </div>
      <div className="cert-grid">
        {CERTIFICATES.map((c) => {
          const n = counts[c.code];
          return (
            <button key={c.code} className={cx('cert-tile', selected === c.code && 'active')} style={{ ['--cert' as string]: c.color }}
              onClick={() => choose(c.code)} aria-pressed={selected === c.code} title={c.description}>
              <span className="cert-tile__top">
                <span className="cert-tile__icon"><Award size={16} /></span>
                <span className="cert-tile__group">{c.group}</span>
              </span>
              <span className="cert-tile__name">{c.short}</span>
              <span className="cert-tile__full">{c.name}</span>
              <span className="cert-tile__count"><b>{n.customers}</b> müşteri{n.leads > 0 && <> · <b>{n.leads}</b> aday</>}</span>
              <span className="progress"><span style={{ width: `${(n.customers / custTotal) * 100}%`, background: c.color }} /></span>
            </button>
          );
        })}
      </div>

      <div ref={listRef} style={{ scrollMarginTop: 80 }}>
        {cert && (
          <div className="cert-holders">
            <div className="cert-holders__head">
              <div style={{ minWidth: 0 }}>
                <h3 className="row gap-sm"><span className="dot" style={{ background: cert.color, width: 10, height: 10 }} />{cert.name}</h3>
                <div className="subtle">{cert.description} · {list.length} firma</div>
              </div>
              <div className="row wrap gap-sm">
                <Segmented value={kind} onChange={setKind} options={[
                  { value: 'all', label: `Tümü (${counts[cert.code].customers + counts[cert.code].leads})` },
                  { value: 'customer', label: `Müşteri (${counts[cert.code].customers})` },
                  { value: 'lead', label: `Aday (${counts[cert.code].leads})` },
                ]} />
                <div className="filters__search" style={{ minWidth: 180 }}>
                  <Search size={15} />
                  <input className="input" placeholder="Firma, şehir, sektör…" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                {can('export.data') && <button className="btn btn-secondary btn-sm" onClick={exportCsv}><Download size={15} /> CSV</button>}
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => choose('')} aria-label="Listeyi kapat"><X size={16} /></button>
              </div>
            </div>
            {sorted.length === 0 ? (
              <EmptyState icon={<Award size={22} />} title="Bu sertifikaya sahip firma yok" text={q ? 'Aramayı değiştirin.' : 'Müşteri ve aday kartlarından sertifika ekleyebilirsiniz.'} />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <SortTh k="name" sort={sort} toggle={toggle}>Firma</SortTh>
                      <SortTh k="kind" sort={sort} toggle={toggle}>Tür</SortTh>
                      <SortTh k="city" sort={sort} toggle={toggle}>Şehir</SortTh>
                      <SortTh k="sector" sort={sort} toggle={toggle}>Sektör</SortTh>
                      <th>Paketler</th>
                      <th>Diğer sertifikalar</th>
                      <SortTh k="value" sort={sort} toggle={toggle} className="right">Yıllık değer</SortTh>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((h) => (
                      <tr key={h.id} className="clickable" onClick={() => navigate(h.to)}>
                        <td>
                          <div className="company-cell">
                            <Avatar name={h.name} />
                            <div style={{ minWidth: 0 }}>
                              <div className="company-cell__name">{h.name}</div>
                              <div className="company-cell__sub">{h.contact}</div>
                            </div>
                          </div>
                        </td>
                        <td className="nowrap">
                          <Badge tone={h.kind === 'customer' ? 'primary' : 'purple'}>{h.kind === 'customer' ? 'Müşteri' : 'Potansiyel'}</Badge>
                          <div className="subtle" style={{ fontSize: 12, marginTop: 3 }}>{h.statusLabel}</div>
                        </td>
                        <td className="nowrap">{h.city}</td>
                        <td className="nowrap">{h.sector}</td>
                        <td><div className="row wrap gap-sm">{h.packageIds.length ? h.packageIds.map((p) => <PackagePill key={p} pkg={pkgMap.get(p)} />) : <span className="subtle">—</span>}</div></td>
                        <td><CertBadges codes={h.certificates.filter((c) => c !== cert.code)} link={false} max={3} /></td>
                        <td className="right num strong">{fmtMoney(h.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
