// Bir sertifikaya sahip firmalar: Excel şablonu, içe/dışa aktarma, arama ve düzenleme.
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Award, BadgeCheck, Building2, Download, FileSpreadsheet, FileText, Pencil, Plus, Search, Target, Trash2, Upload } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import { Badge, EmptyState, Field, Modal, PageHeader, Pagination, SortTh, StatCard, useConfirm, usePagination, useSort, useToast } from '@/components/ui';
import { ImportModal } from '@/components/ExcelMenu';
import { crmMatcher, groupFirms, holdersSheet, normSector, planHolders, registryNow, saveHolders, templateSheets, useRegistry, type CertHolder, type CrmMatch, type HolderFirm } from '@/lib/certRegistry';
import { downloadWorkbook, type ImportPlan, type Row, type SheetDef } from '@/lib/sheets';
import { foldKey } from '@/lib/jobSheets';
import { fmtDate, today, uid } from '@/lib/utils';

const NONE: CertHolder[] = [];
const usd = (n?: number) => (n === undefined ? '—' : `$${n.toLocaleString('tr-TR', { maximumFractionDigits: 0 })}`);
const num = (n: number) => n.toLocaleString('tr-TR');
const EMPTY: CertHolder = { id: '', docNo: '', companyName: '', address: '', taxOffice: '', taxNumber: '', sector: '' };

export default function CertificateFirms() {
  const code = useParams().code ?? '';
  const cert = useDb((d) => d.certificates).find((c) => c.code === code);
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const { user, can } = usePermissions();
  const toast = useToast();
  const confirm = useConfirm();
  const registry = useRegistry();
  const list = registry?.[code] ?? NONE;
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [sector, setSector] = useState('');
  const [year, setYear] = useState('');
  const [crm, setCrm] = useState('');
  const [importing, setImporting] = useState(false);
  const [openKey, setOpenKey] = useState('');
  const [edit, setEdit] = useState<CertHolder | null>(null);
  const canEdit = can('certificates.manage');

  const firms = useMemo(() => groupFirms(list), [list]);
  const match = useMemo(() => crmMatcher(customers, leads, code), [customers, leads, code]);
  const matches = useMemo(() => { const m = new Map<string, CrmMatch>(); firms.forEach((f) => { const x = match(f); if (x) m.set(f.key, x); }); return m; }, [firms, match]);
  const search = useMemo(() => new Map(firms.map((f) => [f.key, foldKey([f.name, f.taxNumber, f.taxOffice, f.address, ...f.docs.flatMap((d) => [d.docNo, d.companyName])].join(' '))])), [firms]);
  const uniq = (v: string[]) => [...new Set(v.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
  const cities = useMemo(() => uniq(firms.map((f) => f.city)), [firms]);
  const sectors = useMemo(() => uniq(list.map((x) => x.sector)), [list]);
  const years = useMemo(() => uniq(list.map((x) => (x.docDate ?? '').slice(0, 4))).reverse(), [list]);
  const shown = useMemo(() => {
    const words = foldKey(q).split(' ').filter(Boolean);
    return firms.filter((f) => (!city || f.city === city)
      && ((!sector && !year) || f.docs.some((d) => (!sector || d.sector === sector) && (!year || d.docDate?.startsWith(year))))
      && (!crm || (crm === 'in') === matches.has(f.key))
      && words.every((w) => search.get(f.key)!.includes(w)));
  }, [firms, city, sector, year, crm, q, matches, search]);
  const { sorted, sort, toggle } = useSort(shown, { key: 'date', dir: 'desc' }, {
    name: (f) => f.name, city: (f) => f.city, docs: (f) => f.docs.length, date: (f) => f.lastDate, exp: (f) => f.exportUsd, imp: (f) => f.importUsd,
  });
  const pg = usePagination(sorted, 25);
  const opened = firms.find((f) => f.key === openKey);
  const unmarked = [...new Map([...matches.values()].filter((m) => !m.marked).map((m) => [m.id, m])).values()];

  if (!cert) return <EmptyState icon={<Award size={22} />} title="Sertifika bulunamadı" action={<Link className="btn btn-secondary" to="/certificates">Sertifikalara dön</Link>} />;

  const def: SheetDef = {
    key: 'holders', title: cert.short, perm: 'certificates.view', editPerm: 'certificates.manage',
    hint: 'Başlıklar şablondakiyle aynı olmalı. Şablonda olmayan sütunlar da firmanın ek bilgisi olarak saklanır.',
    build: () => holdersSheet([{ code, list }]),
    plan: () => { throw new Error('planOverride kullanılır'); },
  };
  const plan = (rows: Row[]): ImportPlan => {
    const p = planHolders(registryNow()[code] ?? [], rows);
    return { ...p, sheet: `${cert.short} belgesine sahip firmalar`, notes: [`Yükleme sonrası listede ${num(groupFirms(p.list).length)} firma, ${num(p.list.length)} belge olacak.`, ...p.notes], apply: () => saveHolders(code, p.list) };
  };
  const slug = code.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const download = async (name: string, sheets: Parameters<typeof downloadWorkbook>[1]) => {
    try { await downloadWorkbook(name, sheets); } catch { toast('Excel dosyası oluşturulamadı.', 'error'); }
  };
  const write = async (next: CertHolder[], ok: string) => {
    try { await saveHolders(code, next); toast(ok); return true; } catch { toast('Kaydedilemedi; tarayıcı depolama alanı dolmuş olabilir.', 'error'); return false; }
  };
  const exportList = () => download(`${slug}-firmalar-${today()}.xlsx`, [{ title: cert.short, data: holdersSheet([{ code, list: sorted.length === firms.length ? list : sorted.flatMap((f) => f.docs) }], { withId: true }) }]);
  const clear = async () => {
    if (await confirm({ title: `${cert.short} firma listesi silinsin mi?`, message: `${num(firms.length)} firma ve ${num(list.length)} belge kaydı kalıcı olarak silinecek. CRM müşterileri ve adayları etkilenmez.`, confirmText: 'Listeyi sil', danger: true })) await write([], 'Liste silindi.');
  };
  const removeDoc = async (d: CertHolder) => {
    if (await confirm({ title: 'Belge kaydı silinsin mi?', message: `${d.docNo || 'Belge'} · ${d.companyName}`, confirmText: 'Sil', danger: true })) await write(list.filter((x) => x.id !== d.id), 'Belge kaydı silindi.');
  };
  const markAll = async () => {
    if (!(await confirm({ title: `${unmarked.length} firma işaretlensin mi?`, message: `Bu listede yer alan ve CRM'de kayıtlı olan ${unmarked.length} müşteri / adayın kartına ${cert.short} sertifikası eklenecek.`, confirmText: 'İşaretle' }))) return;
    actions.markCertificate(code, unmarked.filter((m) => m.type === 'customer').map((m) => m.id), unmarked.filter((m) => m.type === 'lead').map((m) => m.id));
    toast(`${unmarked.length} firmaya ${cert.short} işareti eklendi.`);
  };
  const addLead = (f: HolderFirm) => {
    if (!user) return;
    const d = f.docs[0];
    actions.saveLead({
      companyName: f.name, sector: f.sector, contactName: '', email: '', phone: '', city: f.city, address: f.address || undefined, source: 'other', stage: 'new', probability: 10,
      interests: [], ownerId: user.id, tags: [cert.short], certificates: [code], followStatus: 'Takipte',
      notes: [`${cert.short} listesinden eklendi.`, d.docNo && `Son belge: ${d.docNo}${d.docDate ? ` (${fmtDate(d.docDate)})` : ''}`, f.taxNumber && `Vergi: ${[f.taxOffice, f.taxNumber].filter(Boolean).join(' - ')}`].filter(Boolean).join('\n'),
    }, { syncContact: false });
    toast(`${f.name} potansiyel müşterilere eklendi.`);
  };
  const crmBadge = (f: HolderFirm) => {
    const m = matches.get(f.key);
    return m ? <Badge tone={m.type === 'customer' ? 'primary' : 'purple'}>{m.type === 'customer' ? 'Müşteri' : 'Potansiyel'}</Badge> : <span className="subtle">—</span>;
  };
  const openedMatch = opened && matches.get(opened.key);

  return (
    <>
      <PageHeader title={`${cert.short} · Sertifikalı firmalar`} description={cert.name} back={{ to: '/certificates', label: 'Sertifikalar' }} crumbs={<><Link to="/certificates">Sertifikalar</Link> / {cert.short}</>}
        actions={<>
          <button className="btn btn-secondary" onClick={() => void download(`${slug}-firma-sablonu.xlsx`, templateSheets(cert))}><FileSpreadsheet size={16} /> Şablonu indir</button>
          {can('export.data') && list.length > 0 && <button className="btn btn-secondary" onClick={() => void exportList()}><Download size={16} /> Excel'e aktar</button>}
          {canEdit && <button className="btn btn-secondary" onClick={() => setEdit({ ...EMPTY })}><Plus size={16} /> Firma ekle</button>}
          {canEdit && <button className="btn btn-primary" onClick={() => setImporting(true)}><Upload size={16} /> Excel'den içe aktar</button>}
        </>} />
      <div className="grid grid-3" style={{ marginBottom: 18 }}>
        <StatCard label="Firma" value={num(firms.length)} icon={<Building2 size={18} />} />
        <StatCard label="Belge" value={num(list.length)} icon={<FileText size={18} />} tone="success" />
        <StatCard label="CRM'de kayıtlı" value={num(matches.size)} icon={<BadgeCheck size={18} />} tone="purple"
          meta={unmarked.length > 0 && can('customers.edit') && can('leads.edit') ? <button className="link-btn" onClick={() => void markAll()}>{unmarked.length} firmayı {cert.short} olarak işaretle →</button> : undefined} />
      </div>
      <div className="card">
        {registry === null ? <EmptyState title="Liste yükleniyor…" /> : list.length === 0 ? (
          <EmptyState icon={<Award size={22} />} title={`Henüz ${cert.short} sahibi firma yüklenmedi`} text="Şablonu indirin, firmaları doldurun ve Excel'den içe aktarın."
            action={canEdit ? <button className="btn btn-primary" onClick={() => setImporting(true)}><Upload size={16} /> Excel'den içe aktar</button> : undefined} />
        ) : <>
          <div className="filters">
            <div className="filters__search"><Search size={15} /><input className="input" placeholder="Firma, belge no, vergi no, adres…" value={q} onChange={(e) => { setQ(e.target.value); pg.setPage(1); }} /></div>
            <select className="select" aria-label="İl" value={city} onChange={(e) => setCity(e.target.value)}><option value="">Tüm iller</option>{cities.map((x) => <option key={x}>{x}</option>)}</select>
            <select className="select" aria-label="Sektör" style={{ maxWidth: 260 }} value={sector} onChange={(e) => setSector(e.target.value)}><option value="">Tüm sektörler</option>{sectors.map((x) => <option key={x}>{x}</option>)}</select>
            <select className="select" aria-label="Belge yılı" value={year} onChange={(e) => setYear(e.target.value)}><option value="">Tüm yıllar</option>{years.map((x) => <option key={x}>{x}</option>)}</select>
            <select className="select" aria-label="CRM durumu" value={crm} onChange={(e) => setCrm(e.target.value)}><option value="">CRM durumu: tümü</option><option value="in">CRM'de kayıtlı</option><option value="out">CRM'de yok</option></select>
          </div>
          {sorted.length === 0 ? <EmptyState icon={<Search size={22} />} title="Sonuç yok" text="Aramayı veya filtreleri değiştirin." /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr>
                  <SortTh k="name" sort={sort} toggle={toggle}>Firma</SortTh><SortTh k="city" sort={sort} toggle={toggle}>İl</SortTh><th>Sektör</th>
                  <SortTh k="docs" sort={sort} toggle={toggle} className="right">Belge</SortTh><SortTh k="date" sort={sort} toggle={toggle}>Son belge</SortTh>
                  <SortTh k="exp" sort={sort} toggle={toggle} className="right">İhracat ($)</SortTh><SortTh k="imp" sort={sort} toggle={toggle} className="right">İthalat ($)</SortTh><th>CRM</th>
                </tr></thead>
                <tbody>
                  {pg.slice.map((f) => (
                    <tr key={f.key} className="clickable" onClick={() => setOpenKey(f.key)}>
                      <td style={{ minWidth: 240, maxWidth: 340 }}><div className="strong">{f.name}</div><div className="subtle">{[f.taxOffice, f.taxNumber].filter(Boolean).join(' · ')}</div></td>
                      <td className="nowrap">{f.city || '—'}</td>
                      <td style={{ maxWidth: 170 }}><div className="ellipsis" title={f.sector}>{f.sector || '—'}</div></td>
                      <td className="right num">{f.docs.length}</td>
                      <td className="nowrap"><div className="num">{f.docs[0].docNo || '—'}</div><div className="subtle">{fmtDate(f.docs[0].docDate)}</div></td>
                      <td className="right num nowrap">{usd(f.exportUsd || undefined)}</td>
                      <td className="right num nowrap">{usd(f.importUsd || undefined)}</td>
                      <td>{crmBadge(f)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination {...pg} />
          {canEdit && <div style={{ padding: '0 16px 14px' }}><button className="btn btn-danger-ghost btn-sm" onClick={() => void clear()}><Trash2 size={14} /> Listenin tamamını sil</button></div>}
        </>}
      </div>

      <ImportModal open={importing} onClose={() => setImporting(false)} defs={[def]} planOverride={plan} title={`${cert.short} sahibi firmaları içe aktar`}
        subtitle="Aynı Belge No'lu kayıtlar güncellenir, diğerleri eklenir. Firmalar bu listeye yüklenir; müşteri veya aday kaydı açılmaz." />

      <Modal open={!!opened && !edit} onClose={() => setOpenKey('')} size="lg" title={opened?.name ?? ''} subtitle={opened ? [opened.taxOffice, opened.taxNumber].filter(Boolean).join(' · ') : undefined}
        footer={opened && <>
          {openedMatch ? <Link className="btn btn-primary" to={`/${openedMatch.type === 'customer' ? 'customers' : 'leads'}/${openedMatch.id}`}>{openedMatch.type === 'customer' ? 'Müşteri kartını aç' : 'Aday kartını aç'}</Link>
            : can('leads.create') && <button className="btn btn-primary" onClick={() => addLead(opened)}><Target size={15} /> Potansiyel müşteriye ekle</button>}
        </>}>
        {opened && <>
          <div>{opened.address || 'Adres yok'}</div>
          <div className="subtle" style={{ margin: '4px 0 14px' }}>{opened.sector}</div>
          {opened.docs.map((d) => (
            <div key={d.id} className="holder-doc">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="strong num">{d.docNo || 'Belge no yok'} <span className="subtle">· {fmtDate(d.docDate)}</span></div>
                <div className="subtle">İhracat {usd(d.exportUsd)} · İthalat {usd(d.importUsd)}</div>
                {Object.entries(d.extra ?? {}).filter(([, v]) => v).map(([k, v]) => <div key={k} className="subtle">{k}: {v}</div>)}
              </div>
              {canEdit && <>
                <button className="btn btn-ghost btn-icon btn-sm" aria-label="Belgeyi düzenle" onClick={() => setEdit({ ...d })}><Pencil size={14} /></button>
                <button className="btn btn-danger-ghost btn-icon btn-sm" aria-label="Belgeyi sil" onClick={() => void removeDoc(d)}><Trash2 size={14} /></button>
              </>}
            </div>
          ))}
        </>}
      </Modal>
      {edit && <HolderModal value={edit} list={list} onClose={() => setEdit(null)} onSave={async (h) => {
        const isNew = !h.id;
        const next = isNew ? [...list, { ...h, id: uid('ch_') }] : list.map((x) => (x.id === h.id ? h : x));
        if (await write(next, isNew ? 'Firma eklendi.' : 'Kayıt güncellendi.')) setEdit(null);
      }} />}
    </>
  );
}

function HolderModal({ value, list, onClose, onSave }: { value: CertHolder; list: CertHolder[]; onClose: () => void; onSave: (h: CertHolder) => void }) {
  const [f, setF] = useState(value);
  const [error, setError] = useState('');
  const set = <K extends keyof CertHolder>(k: K, v: CertHolder[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = () => {
    if (!f.companyName.trim()) { setError('Firma ünvanı zorunludur.'); return; }
    if (f.docNo.trim() && list.some((x) => x.id !== f.id && foldKey(x.docNo) === foldKey(f.docNo))) { setError(`${f.docNo} numaralı belge zaten listede.`); return; }
    onSave({ ...f, companyName: f.companyName.trim(), docNo: f.docNo.trim(), taxNumber: f.taxNumber.replace(/\D/g, ''), sector: normSector(f.sector) });
  };
  const amount = (v: string) => (v === '' ? undefined : Number(v));
  return (
    <Modal open onClose={onClose} title={value.id ? 'Kaydı düzenle' : 'Firma ekle'} footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Kaydet</button></>}>
      <div className="form-grid">
        <Field label="Firma ünvanı" required className="span-2"><input className="input" value={f.companyName} onChange={(e) => set('companyName', e.target.value)} autoFocus /></Field>
        <Field label="Belge no"><input className="input" value={f.docNo} onChange={(e) => set('docNo', e.target.value)} /></Field>
        <Field label="Belge tarihi"><input className="input" type="date" value={f.docDate ?? ''} onChange={(e) => set('docDate', e.target.value || undefined)} /></Field>
        <Field label="Vergi dairesi"><input className="input" value={f.taxOffice} onChange={(e) => set('taxOffice', e.target.value)} /></Field>
        <Field label="Vergi no"><input className="input" inputMode="numeric" value={f.taxNumber} onChange={(e) => set('taxNumber', e.target.value)} /></Field>
        <Field label="Adres" className="span-2"><textarea className="textarea" rows={2} value={f.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="Sektör" className="span-2"><input className="input" value={f.sector} onChange={(e) => set('sector', e.target.value)} /></Field>
        <Field label="Öngörülen ihracat ($)"><input className="input" type="number" step="any" value={f.exportUsd ?? ''} onChange={(e) => set('exportUsd', amount(e.target.value))} /></Field>
        <Field label="Öngörülen ithalat ($)"><input className="input" type="number" step="any" value={f.importUsd ?? ''} onChange={(e) => set('importUsd', amount(e.target.value))} /></Field>
        {error && <div className="callout tone-danger span-2">{error}</div>}
      </div>
    </Modal>
  );
}
