import { useMemo, useState } from 'react';
import { WhatsAppButton } from '@/components/Contact';
import { Link, useNavigate } from 'react-router-dom';
import { Columns3, Download, List, Plus, Rows3, Search, Send, Target, Upload } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import { CITIES, LEAD_FOLLOW_STATUSES, LEAD_PLANNING, LEAD_QUESTIONS, LEAD_SOURCES, LEAD_STAGES, STAGE_MAP } from '@/lib/constants';
import { useQueryFilters } from '@/lib/hooks';
import { applyDiscount, cx, downloadCSV, fmtDate, fmtMoney, listPriceFor, matches } from '@/lib/utils';
import { followTone } from './LeadDetail';
import type { Lead, LeadStage, ServicePackage } from '@/data/types';
import { Avatar, Badge, EmptyState, FilterToggle, MultiSelectFilter, useCardTable, PackagePill, PageHeader, Pagination, Segmented, SortTh, usePagination, useSort, useToast } from '@/components/ui';
import { ExcelMenu } from '@/components/ExcelMenu';
import { certFirms, countFirms, useRegistry } from '@/lib/certRegistry';

/** Adayın tahmini yıllık değeri */
export const leadValue = (l: Lead, pkgMap: Map<string, ServicePackage>) =>
  l.interests.reduce((a, i) => {
    const net = applyDiscount(listPriceFor(pkgMap.get(i.packageId), i.billingCycle), i.discountType, i.discountValue);
    return a + (i.billingCycle === 'monthly' ? net * 12 : net);
  }, 0);

const KEYS = ['q', 'pkg', 'city', 'stage', 'source', 'owner', 'from', 'to', 'view', 'follow', 'plan'] as const;

export default function Leads() {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const toast = useToast();
  const leads = useDb((d) => d.leads);
  const customers = useDb((d) => d.customers);
  const certs = useDb((d) => d.certificates);
  const registry = useRegistry();
  // Sertifika listelerinden gelen, henüz takibe alınmamış firmalar
  const pool = useMemo(() => certs.filter((c) => registry?.[c.code]?.length).map((c) => ({ c, n: countFirms(certFirms(registry![c.code], customers, leads, c.code)).potential })).filter((x) => x.n > 0), [certs, registry, customers, leads]);
  const packages = useDb((d) => d.packages);
  const users = useDb((d) => d.users);
  const pkgMap = useMemo(() => new Map(packages.map((p) => [p.id, p])), [packages]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const { values: f, set } = useQueryFilters(KEYS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const cardRef = useCardTable();
  const filterCount = Object.entries(f).filter(([k, v]) => v && !['q', 'view', 'show', 'status', 'asof', 'sort'].includes(k)).length;
  const view = (f.view || 'board') as 'board' | 'list';
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<LeadStage | null>(null);

  const selPkgs = useMemo(() => (f.pkg ? f.pkg.split(',') : []), [f.pkg]);
  const filtered = useMemo(() => leads.filter((l) =>
    matches(f.q, l.companyName, l.contactName, l.email, l.phone, l.leadCode, l.taxNumber, l.reference, l.district) &&
    (!f.follow || (l.followStatus ?? '') === f.follow) && (!f.plan || (l.planning ?? '') === f.plan) &&
    (selPkgs.length === 0 || l.interests.some((i) => selPkgs.includes(i.packageId))) &&
    (!f.city || l.city === f.city) && (!f.stage || l.stage === f.stage) &&
    (!f.source || l.source === f.source) && (!f.owner || l.ownerId === f.owner) &&
    (!f.from || l.createdAt.slice(0, 10) >= f.from) && (!f.to || l.createdAt.slice(0, 10) <= f.to),
  ), [leads, f.q, selPkgs, f.city, f.stage, f.source, f.owner, f.from, f.to, f.follow, f.plan]);
  const followOpts = useMemo(() => [...new Set([...LEAD_FOLLOW_STATUSES, ...leads.map((l) => l.followStatus ?? '').filter(Boolean)])], [leads]);
  const planOpts = useMemo(() => [...new Set([...LEAD_PLANNING, ...leads.map((l) => l.planning ?? '').filter(Boolean)])], [leads]);

  const { sorted, sort, toggle } = useSort(filtered, { key: 'created', dir: 'desc' }, {
    name: (l) => l.companyName, city: (l) => l.city, value: (l) => leadValue(l, pkgMap), created: (l) => l.createdAt,
    close: (l) => l.expectedCloseDate ?? '', stage: (l) => LEAD_STAGES.findIndex((s) => s.key === l.stage),
    code: (l) => l.leadCode ?? '', follow: (l) => l.followStatus ?? '', plan: (l) => l.planning ?? '',
    contact: (l) => l.lastContactDate ?? '', meeting: (l) => l.lastMeetingDate ?? '',
  });
  const pg = usePagination(sorted, 12);
  const openPipeline = filtered.filter((l) => !['won', 'lost'].includes(l.stage));
  const weighted = openPipeline.reduce((a, l) => a + leadValue(l, pkgMap) * (l.probability / 100), 0);

  const drop = (stage: LeadStage) => {
    if (!dragId || !can('leads.edit')) return;
    const l = leads.find((x) => x.id === dragId);
    if (l && l.stage !== stage) {
      actions.moveLead(dragId, stage, STAGE_MAP[stage].probability);
      toast(`${l.companyName} → ${STAGE_MAP[stage].label}`);
    }
    setDragId(null); setOverStage(null);
  };

  // Dışa aktarma: “Potansiyel Müşteriler” Excel düzeniyle aynı sütunlar (tekrar içe aktarılabilir)
  const yn = (v?: boolean) => (v === undefined ? '' : v ? 'Evet' : 'Hayır');
  const exportCsv = () => downloadCSV('potansiyel-musteriler.csv', [
    ['Müşteri ID', 'Firma Adı', 'İl', 'İlçe', 'Durum', 'Planlama', 'Sektör', 'İlgili Kişi', 'Ünvan', 'Referans kişi/kaynak', 'İlgilenilen Ürün/Hizmet Grubu',
      'Son İletişim Tarihi', 'Notlar', 'Son Görüşme Tarihi', 'Telefon', 'E-posta', ...LEAD_QUESTIONS.map((q) => q.label), 'Aşama', 'Temsilci'],
    ...sorted.map((l) => [l.leadCode ?? '', l.companyName, l.city, l.district ?? '', l.followStatus ?? '', l.planning ?? '', l.sector, l.contactName, l.contactTitle ?? '',
      l.reference ?? '', l.interests.map((i) => pkgMap.get(i.packageId)?.name).join(', '), fmtDate(l.lastContactDate).replace('—', ''), l.notes ?? '',
      fmtDate(l.lastMeetingDate).replace('—', ''), l.phone, l.email, ...LEAD_QUESTIONS.map((q) => yn(l.profile?.[q.key])), STAGE_MAP[l.stage].label, userMap.get(l.ownerId)?.name ?? '']),
  ]);

  return (
    <>
      <PageHeader title="Potansiyel Müşteriler"
        description={`${openPipeline.length} açık fırsat · Toplam huni ${fmtMoney(openPipeline.reduce((a, l) => a + leadValue(l, pkgMap), 0))} · Ağırlıklı ${fmtMoney(weighted)}`}
        actions={<>
          <ExcelMenu sheet="leads" />
          <Segmented value={view} onChange={(v) => set('view', v === 'board' ? '' : v)} options={[
            { value: 'board', label: <><Columns3 size={14} /> Pano</> }, { value: 'list', label: <><List size={14} /> Liste</> },
          ]} />
          {can('export.data') && <button className="btn btn-secondary" onClick={exportCsv}><Download size={16} /> CSV</button>}
          {can('messages.send') && <button className="btn btn-secondary" title="Filtrelenen adaylara toplu e-posta"
            onClick={() => navigate('/messages?tab=compose', { state: { audience: 'leads', ids: filtered.map((l) => l.id) } })}><Send size={16} /> E-posta</button>}
          {can('leads.create') && <>
            <Link to="/leads/import" className="btn btn-secondary"><Upload size={16} /> İçe Aktar</Link>
            <Link to="/leads/bulk" className="btn btn-secondary"><Rows3 size={16} /> Toplu Ekle</Link>
            <Link to="/leads/new" className="btn btn-primary"><Plus size={16} /> Yeni Aday</Link>
          </>}
        </>}
      />

      {pool.length > 0 && can('certificates.view') && (
        <div className="card card__body row wrap gap-sm" style={{ marginBottom: 18 }}>
          <Target size={16} /><span><b>Takibe alınmayı bekleyen potansiyel firmalar</b> <span className="subtle">sertifika listelerinden:</span></span>
          {pool.map(({ c, n }) => <Link key={c.code} className="btn btn-secondary btn-sm" to={`/certificates/${encodeURIComponent(c.code)}?durum=potential`}>{c.short} belgesi olan {n.toLocaleString('tr-TR')} firma →</Link>)}
        </div>
      )}
      <div className="card" style={{ marginBottom: 18 }}>
        <div className={cx('filters filters--collapsible', filtersOpen && 'open')} style={{ borderBottom: 0 }}>
          <FilterToggle open={filtersOpen} onToggle={() => setFiltersOpen((v) => !v)} count={filterCount} />
          <div className="filters__search"><Search size={15} />
            <input className="input" placeholder="Firma, yetkili, e-posta…" value={f.q} onChange={(e) => set('q', e.target.value)} />
          </div>
          <MultiSelectFilter label="Hizmet" allLabel="Tüm hizmetler" value={selPkgs} onChange={(v) => set('pkg', v.join(','))}
            options={packages.map((p) => ({ value: p.id, label: p.name, sub: p.code, color: p.color }))} />
          <select className="select" value={f.follow} onChange={(e) => set('follow', e.target.value)}>
            <option value="">Tüm durumlar</option>{followOpts.map((x) => <option key={x}>{x}</option>)}
          </select>
          <select className="select" value={f.plan} onChange={(e) => set('plan', e.target.value)}>
            <option value="">Tüm planlamalar</option>{planOpts.map((x) => <option key={x}>{x}</option>)}
          </select>
          <select className="select" value={f.city} onChange={(e) => set('city', e.target.value)}>
            <option value="">Tüm iller</option>{CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          {view === 'list' && (
            <select className="select" value={f.stage} onChange={(e) => set('stage', e.target.value)}>
              <option value="">Tüm aşamalar</option>{LEAD_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          )}
          <select className="select" value={f.source} onChange={(e) => set('source', e.target.value)}>
            <option value="">Tüm kaynaklar</option>{Object.entries(LEAD_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="select" value={f.owner} onChange={(e) => set('owner', e.target.value)}>
            <option value="">Tüm temsilciler</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <div className="date-range" title="Kayıt tarihi aralığı">
            <input type="date" className="input" value={f.from} onChange={(e) => set('from', e.target.value)} />
            <span className="subtle">–</span>
            <input type="date" className="input" value={f.to} onChange={(e) => set('to', e.target.value)} />
          </div>
        </div>
      </div>

      {view === 'board' ? (
        <div className="kanban">
          {LEAD_STAGES.map((s) => {
            const items = filtered.filter((l) => l.stage === s.key);
            return (
              <div key={s.key} className={cx('kanban__col', overStage === s.key && 'over')}
                onDragOver={(e) => { e.preventDefault(); setOverStage(s.key); }} onDragLeave={() => setOverStage(null)} onDrop={() => drop(s.key)}>
                <div className="kanban__head">
                  <span className="kanban__title"><Badge tone={s.tone} dot>{s.label}</Badge></span>
                  <span className="subtle">{items.length}</span>
                </div>
                <div className="kanban__sum">{fmtMoney(items.reduce((a, l) => a + leadValue(l, pkgMap), 0))} / yıl</div>
                <div className="kanban__list">
                  {items.map((l) => {
                    const owner = userMap.get(l.ownerId);
                    return (
                      <div key={l.id} className={cx('kcard', dragId === l.id && 'dragging')} draggable={can('leads.edit')}
                        onDragStart={() => setDragId(l.id)} onDragEnd={() => { setDragId(null); setOverStage(null); }}
                        onClick={() => navigate(`/leads/${l.id}`)}>
                        <div className="kcard__title">{l.companyName}</div>
                        <div className="subtle">{[l.contactName, l.city].filter(Boolean).join(' · ')} <WhatsAppButton phone={l.phone} /></div>
                        {(l.followStatus || l.planning) && (
                          <div className="row wrap gap-sm" style={{ marginTop: 6 }}>
                            {l.followStatus && <Badge tone={followTone(l.followStatus)}>{l.followStatus}</Badge>}
                            {l.planning && <Badge tone="info">{l.planning}</Badge>}
                          </div>
                        )}
                        <div className="row wrap gap-sm" style={{ marginTop: 8 }}>
                          {l.interests.map((i) => <PackagePill key={i.packageId} pkg={pkgMap.get(i.packageId)} />)}
                        </div>
                        <div className="kcard__meta">
                          <span className="strong num" style={{ color: 'var(--text)' }}>{fmtMoney(leadValue(l, pkgMap))}</span>
                          {owner && <Avatar name={owner.name} size="sm" />}
                        </div>
                      </div>
                    );
                  })}
                  {items.length === 0 && <div className="subtle" style={{ textAlign: 'center', padding: 20 }}>Kart yok</div>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card">
          {filtered.length === 0 ? <EmptyState icon={<Target size={24} />} title="Aday bulunamadı" /> : (
            <>
              <div className="table-wrap">
                <table ref={cardRef} className="table table--cards">
                  <thead><tr>
                    <SortTh k="name" sort={sort} toggle={toggle}>Firma</SortTh>
                    <SortTh k="city" sort={sort} toggle={toggle}>İl / İlçe</SortTh>
                    <SortTh k="follow" sort={sort} toggle={toggle}>Durum</SortTh>
                    <SortTh k="plan" sort={sort} toggle={toggle}>Planlama</SortTh>
                    <th>İlgilenilen Hizmetler</th>
                    <SortTh k="contact" sort={sort} toggle={toggle}>Son İletişim</SortTh>
                    <SortTh k="meeting" sort={sort} toggle={toggle}>Son Görüşme</SortTh>
                    <SortTh k="stage" sort={sort} toggle={toggle}>Aşama</SortTh>
                    <SortTh k="value" sort={sort} toggle={toggle} className="right">Tahmini Değer</SortTh>
                    <th>Temsilci</th>
                  </tr></thead>
                  <tbody>
                    {pg.slice.map((l) => (
                      <tr key={l.id} className="clickable" onClick={() => navigate(`/leads/${l.id}`)}>
                        <td><div className="company-cell"><Avatar name={l.companyName} /><div>
                          <div className="company-cell__name">{l.companyName}</div>
                          <div className="company-cell__sub">{[l.leadCode && `#${l.leadCode}`, l.contactName, l.contactTitle, l.sector].filter(Boolean).join(' · ')} <WhatsAppButton phone={l.phone} /></div>
                        </div></div></td>
                        <td>{l.city || '—'}{l.district && <div className="subtle">{l.district}</div>}</td>
                        <td>{l.followStatus ? <Badge tone={followTone(l.followStatus)}>{l.followStatus}</Badge> : <span className="subtle">—</span>}</td>
                        <td>{l.planning || <span className="subtle">—</span>}</td>
                        <td><div className="row wrap gap-sm">{l.interests.map((i) => <PackagePill key={i.packageId} pkg={pkgMap.get(i.packageId)} />)}</div></td>
                        <td className="num nowrap">{fmtDate(l.lastContactDate)}</td>
                        <td className="num nowrap">{fmtDate(l.lastMeetingDate)}</td>
                        <td><Badge tone={STAGE_MAP[l.stage].tone} dot>{STAGE_MAP[l.stage].label}</Badge></td>
                        <td className="right num strong">{fmtMoney(leadValue(l, pkgMap))}<div className="subtle">%{l.probability}</div></td>
                        <td>{userMap.get(l.ownerId) && <Avatar name={userMap.get(l.ownerId)!.name} size="sm" />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination {...pg} />
            </>
          )}
        </div>
      )}
    </>
  );
}
