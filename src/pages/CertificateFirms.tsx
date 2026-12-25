// Bir sertifikaya sahip tüm firmalar tek listede: Excel'den gelen potansiyel müşteriler, takipteki adaylar, müşteriler.
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Award, Building2, Download, FileSpreadsheet, FileText, Pencil, Plus, Search, Target, Trash2, Upload, Users } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import { Badge, EmptyState, Field, Modal, PageHeader, PackagePill, Pagination, Segmented, SortTh, StatCard, useConfirm, usePagination, useSort, useToast } from '@/components/ui';
import { ImportModal } from '@/components/ExcelMenu';
import { FIRM_STATUS, certFirms, countFirms, groupFirms, holdersSheet, normSector, planMinistryBook, saveHolders, templateSheets, useRegistry, type CertFirm, type CertHolder, type FirmStatus } from '@/lib/certRegistry';
import { downloadWorkbook, type SheetDef } from '@/lib/sheets';
import { foldKey } from '@/lib/jobSheets';
import { fmtDate, today, uid } from '@/lib/utils';

/** Listeyi kaydeder, VKN'si listede olan müşteri ve aday kartlarına sertifikayı işler */
export const applyHolderList = async (code: string, list: CertHolder[]) => { await saveHolders(code, list); actions.syncListCertificates(); };
const NONE: CertHolder[] = [];
const usd = (n?: number) => (n === undefined ? '—' : `$${n.toLocaleString('tr-TR', { maximumFractionDigits: 0 })}`);
const num = (n: number) => n.toLocaleString('tr-TR');
/** Tek seferde takibe alınabilecek firma sayısı (aday listesi yönetilebilir kalsın, tarayıcı alanı dolmasın) */
const MAX_BULK = 200;
const EMPTY: CertHolder = { id: '', docNo: '', companyName: '', address: '', taxOffice: '', taxNumber: '', sector: '' };

export default function CertificateFirms() {
  const code = useParams().code ?? '';
  const cert = useDb((d) => d.certificates).find((c) => c.code === code);
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const packages = useDb((d) => d.packages);
  const users = useDb((d) => d.users);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user, can } = usePermissions();
  const toast = useToast();
  const confirm = useConfirm();
  const registry = useRegistry();
  const list = registry?.[code] ?? NONE;
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [sector, setSector] = useState('');
  const [year, setYear] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [owner, setOwner] = useState('');
  const [importing, setImporting] = useState(false);
  const [openKey, setOpenKey] = useState('');
  const [edit, setEdit] = useState<CertHolder | null>(null);
  const canEdit = can('certificates.manage');
  const status = (params.get('durum') ?? '') as FirmStatus | '';
  const setStatus = (v: FirmStatus | '') => { setPicked(new Set()); pg.setPage(1); setParams(v ? { durum: v } : {}, { replace: true, preventScrollReset: true }); };

  const pkgMap = useMemo(() => new Map(packages.map((p) => [p.id, p])), [packages]);
  const firms = useMemo(() => certFirms(list, customers, leads, code), [list, customers, leads, code]);
  const active = useMemo(() => list.filter((x) => !x.cancelled), [list]);
  const lastDate = useMemo(() => active.reduce((m, x) => ((x.docDate ?? '') > m ? x.docDate! : m), ''), [active]);
  const counts = useMemo(() => countFirms(firms), [firms]);
  const search = useMemo(() => new Map(firms.map((f) => [f.key, foldKey([f.name, f.taxNumber, f.taxOffice, f.address, ...f.docs.flatMap((d) => [d.docNo, d.companyName])].join(' '))])), [firms]);
  const uniq = (v: string[]) => [...new Set(v.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
  const cities = useMemo(() => uniq(firms.map((f) => f.city)), [firms]);
  const sectors = useMemo(() => uniq(firms.flatMap((f) => (f.docs.length ? f.docs.map((d) => d.sector) : [f.sector]))), [firms]);
  const years = useMemo(() => uniq(list.map((x) => (x.docDate ?? '').slice(0, 4))).reverse(), [list]);
  const shown = useMemo(() => {
    const words = foldKey(q).split(' ').filter(Boolean);
    return firms.filter((f) => (!city || f.city === city)
      && ((!sector && !year) || f.docs.some((d) => (!sector || d.sector === sector) && (!year || d.docDate?.startsWith(year))) || (!f.docs.length && !year && f.sector === sector))
      && (!status || f.status === status)
      && words.every((w) => search.get(f.key)!.includes(w)));
  }, [firms, city, sector, year, status, q, search]);
  const { sorted, sort, toggle } = useSort(shown, { key: 'date', dir: 'desc' }, {
    name: (f) => f.name, city: (f) => f.city, docs: (f) => f.docs.length, date: (f) => f.lastDate, exp: (f) => f.exportUsd, imp: (f) => f.importUsd,
  });
  const pg = usePagination(sorted, 25);
  const opened = firms.find((f) => f.key === openKey);
  const unmarked = firms.flatMap((f) => (f.crm && !f.crm.marked ? [f.crm] : []));
  const selected = shown.filter((f) => f.status === 'potential' && picked.has(f.key));
  const pagePotential = pg.slice.filter((f) => f.status === 'potential');
  const canLead = can('leads.create');

  if (!cert) return <EmptyState icon={<Award size={22} />} title="Sertifika bulunamadı" action={<Link className="btn btn-secondary" to="/certificates">Sertifikalara dön</Link>} />;

  const def: SheetDef = {
    key: 'holders', title: cert.short, perm: 'certificates.view', editPerm: 'certificates.manage',
    hint: 'Başlıklar şablondakiyle aynı olmalı. Şablonda olmayan sütunlar da firmanın ek bilgisi olarak saklanır.',
    build: () => holdersSheet([{ code, list }]),
    plan: () => { throw new Error('bookPlan kullanılır'); },
  };
  const slug = code.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const download = async (name: string, sheets: Parameters<typeof downloadWorkbook>[1]) => {
    try { await downloadWorkbook(name, sheets); } catch { toast('Excel dosyası oluşturulamadı.', 'error'); }
  };
  const write = async (next: CertHolder[], ok: string) => {
    try { await saveHolders(code, next); toast(ok); return true; } catch { toast('Kaydedilemedi; tarayıcı depolama alanı dolmuş olabilir.', 'error'); return false; }
  };
  const exportList = () => {
    // Belgesi olmayan CRM firmaları da tek satırla yazılır; son iki sütun yalnızca bilgi içindir
    const rows = sorted.flatMap((f) => (f.docs.length ? f.docs : [{ ...EMPTY, companyName: f.name, address: f.address, taxOffice: f.taxOffice, taxNumber: f.taxNumber, sector: f.sector }]).map((d) => ({ f, d })));
    const data = holdersSheet([{ code, list: rows.map((x) => x.d) }], { withId: true });
    data.headers.push('CRM DURUMU', 'BİZDEN ALDIĞI HİZMETLER');
    data.rows.forEach((r, i) => { const { f } = rows[i]; r.push(FIRM_STATUS[f.status].label, f.status === 'customer' ? f.serviceIds.map((p) => pkgMap.get(p)?.name).filter(Boolean).join(', ') : ''); });
    return download(`${slug}-firmalar-${today()}.xlsx`, [{ title: cert.short, data }]);
  };
  const clear = async () => {
    if (await confirm({ title: `${cert.short} firma listesi silinsin mi?`, message: `Excel'den yüklenen ${num(groupFirms(list).length)} firma ve ${num(list.length)} belge kaydı kalıcı olarak silinecek. Müşteri ve aday kartları etkilenmez.`, confirmText: 'Listeyi sil', danger: true })) await write([], 'Liste silindi.');
  };
  const removeDoc = async (d: CertHolder) => {
    if (await confirm({ title: 'Belge kaydı silinsin mi?', message: `${d.docNo || 'Belge'} · ${d.companyName}`, confirmText: 'Sil', danger: true })) await write(list.filter((x) => x.id !== d.id), 'Belge kaydı silindi.');
  };
  const markAll = async () => {
    if (!(await confirm({ title: `${unmarked.length} firma işaretlensin mi?`, message: `Bu listede yer alan ve CRM'de kayıtlı olan ${unmarked.length} müşteri / adayın kartına ${cert.short} sertifikası eklenecek.`, confirmText: 'İşaretle' }))) return;
    actions.markCertificate(code, unmarked.filter((m) => m.type === 'customer').map((m) => m.id), unmarked.filter((m) => m.type === 'lead').map((m) => m.id));
    toast(`${unmarked.length} firmaya ${cert.short} işareti eklendi.`);
  };
  /** Potansiyel firmaları Potansiyel Müşteriler'e taşır. Belge sahibi olması hizmet istediği anlamına gelmediği için hizmet satırı eklenmez. */
  const follow = (targets: CertFirm[]) => {
    if (!user || !targets.length) return;
    const n = actions.bulkAddLeads(targets.map((f) => {
      const d = f.docs[0];
      return {
        companyName: f.name, sector: f.sector, contactName: '', email: '', phone: '', city: f.city, address: f.address || undefined, source: 'other' as const, stage: 'new' as const, probability: 10,
        taxNumber: f.taxNumber || undefined, taxOffice: f.taxOffice || undefined, interests: [], ownerId: owner || user.id, tags: [`${cert.short} belgesi`], certificates: [code], followStatus: 'Takipte', planning: 'Aranacak', reference: `${cert.short} belge listesi`,
        ...(code === 'DIIB' ? { profile: { hasDiib: true } } : {}),
        notes: [d?.docNo && `Sahip olduğu belge: ${d.docNo}${d.docDate ? ` (${fmtDate(d.docDate)})` : ''}${f.docs.length > 1 ? `, toplam ${f.docs.length} belge` : ''}`,
          (f.exportUsd || f.importUsd) && `Öngörülen ihracat ${usd(f.exportUsd)}, ithalat ${usd(f.importUsd)}`].filter(Boolean).join('\n'),
      };
    }), 'bulk');
    setPicked(new Set());
    toast(n === 1 ? `${targets[0].name} takibe alındı.` : `${n} firma takibe alındı; Potansiyel Müşteriler sayfasında.`);
  };
  const pick = (keys: string[], on: boolean) => setPicked((s) => { const n = new Set(s); keys.forEach((k) => (on ? n.add(k) : n.delete(k))); return n; });

  return (
    <>
      <PageHeader title={`${cert.short} belgesine sahip firmalar`} description={`${cert.name} sahibi firmalar, hizmetlerimiz için potansiyel müşteridir. Belge, bizden aldıkları hizmeti göstermez; o bilgi ayrı sütundadır.`} back={{ to: '/certificates', label: 'Sertifikalar' }} crumbs={<><Link to="/certificates">Sertifikalar</Link> / {cert.short}</>}
        actions={<>
          <button className="btn btn-secondary" onClick={() => void download(`${slug}-firma-sablonu.xlsx`, templateSheets(cert))}><FileSpreadsheet size={16} /> Şablonu indir</button>
          {can('export.data') && firms.length > 0 && <button className="btn btn-secondary" onClick={() => void exportList()}><Download size={16} /> Excel'e aktar</button>}
          {canEdit && <button className="btn btn-secondary" onClick={() => setEdit({ ...EMPTY })}><Plus size={16} /> Firma ekle</button>}
          {canEdit && <button className="btn btn-primary" onClick={() => setImporting(true)}><Upload size={16} /> Excel'den içe aktar</button>}
        </>} />
      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <StatCard label="Potansiyel" value={num(counts.potential)} icon={<Target size={18} />} tone="warning" meta="Listeden, henüz takipte değil" />
        <StatCard label="Takipteki aday" value={num(counts.lead)} icon={<Users size={18} />} tone="purple" meta="Potansiyel Müşteriler'de" />
        <StatCard label="Müşteri" value={num(counts.customer)} icon={<Building2 size={18} />}
          meta={unmarked.length > 0 && can('customers.edit') && can('leads.edit') ? <button className="link-btn" onClick={() => void markAll()}>{unmarked.length} CRM kartına {cert.short} belgesini işle →</button> : 'Bu belgeye sahip müşteriler'} />
        <StatCard label="Geçerli belge" value={num(active.length)} icon={<FileText size={18} />} tone="success" meta={[lastDate && `Son belge ${fmtDate(lastDate)}`, list.length > active.length && `${num(list.length - active.length)} iptal`].filter(Boolean).join(' · ') || "Excel'den yüklenen"} />
      </div>
      <div className="card">
        {registry === null ? <EmptyState title="Liste yükleniyor…" /> : firms.length === 0 ? (
          <EmptyState icon={<Award size={22} />} title={`Henüz ${cert.short} sahibi firma yüklenmedi`} text="Şablonu indirin, firmaları doldurun ve Excel'den içe aktarın."
            action={canEdit ? <button className="btn btn-primary" onClick={() => setImporting(true)}><Upload size={16} /> Excel'den içe aktar</button> : undefined} />
        ) : <>
          <div style={{ padding: '14px 16px 0' }}><Segmented value={status} onChange={setStatus} options={[
            { value: '', label: `Tümü (${num(firms.length)})` }, { value: 'potential', label: `Potansiyel (${num(counts.potential)})` },
            { value: 'lead', label: `Aday (${num(counts.lead)})` }, { value: 'customer', label: `Müşteri (${num(counts.customer)})` },
          ]} /></div>
          <div className="filters">
            <div className="filters__search"><Search size={15} /><input className="input" placeholder="Firma, belge no, vergi no, adres…" value={q} onChange={(e) => { setQ(e.target.value); pg.setPage(1); }} /></div>
            <select className="select" aria-label="İl" value={city} onChange={(e) => setCity(e.target.value)}><option value="">Tüm iller</option>{cities.map((x) => <option key={x}>{x}</option>)}</select>
            <select className="select" aria-label="Sektör" style={{ maxWidth: 260 }} value={sector} onChange={(e) => setSector(e.target.value)}><option value="">Tüm sektörler</option>{sectors.map((x) => <option key={x}>{x}</option>)}</select>
            <select className="select" aria-label="Belge yılı" value={year} onChange={(e) => setYear(e.target.value)}><option value="">Tüm yıllar</option>{years.map((x) => <option key={x}>{x}</option>)}</select>
          </div>
          {selected.length > 0 && (
            <div className="bulk-bar">
              <span className="strong">{num(selected.length)} firma seçili</span>
              {selected.length < counts.potential && shown.length > pg.slice.length && selected.length < MAX_BULK && <button className="link-btn" onClick={() => setPicked(new Set(sorted.filter((f) => f.status === 'potential').slice(0, MAX_BULK).map((f) => f.key)))}>Süzülen listeden ilk {MAX_BULK} firmayı seç</button>}
              <select className="select" aria-label="Temsilci" style={{ width: 'auto' }} value={owner || user?.id} onChange={(e) => setOwner(e.target.value)}>{users.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>Temsilci: {u.name}</option>)}</select>
              <button className="btn btn-primary btn-sm" disabled={selected.length > MAX_BULK} onClick={() => follow(selected)}><Target size={14} /> Takibe al</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set())}>Seçimi kaldır</button>
              {selected.length > MAX_BULK && <span className="subtle">Tek seferde en fazla {MAX_BULK} firma takibe alınabilir.</span>}
            </div>
          )}
          {sorted.length === 0 ? <EmptyState icon={<Search size={22} />} title="Sonuç yok" text="Aramayı veya filtreleri değiştirin." /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr>
                  {canLead && <th style={{ width: 36 }}><input type="checkbox" aria-label="Sayfadaki potansiyelleri seç" disabled={!pagePotential.length} checked={pagePotential.length > 0 && pagePotential.every((f) => picked.has(f.key))} onChange={(e) => pick(pagePotential.map((f) => f.key), e.target.checked)} /></th>}
                  <SortTh k="name" sort={sort} toggle={toggle}>Firma</SortTh><th>Durum</th><th>Bizden aldığı hizmetler</th><SortTh k="city" sort={sort} toggle={toggle}>İl</SortTh><th>Sektör</th>
                  <SortTh k="date" sort={sort} toggle={toggle}>Son {cert.short} belgesi</SortTh><SortTh k="docs" sort={sort} toggle={toggle} className="right">Belge</SortTh>
                  <SortTh k="exp" sort={sort} toggle={toggle} className="right">İhracat ($)</SortTh><SortTh k="imp" sort={sort} toggle={toggle} className="right">İthalat ($)</SortTh>
                </tr></thead>
                <tbody>
                  {pg.slice.map((f) => (
                    <tr key={f.key} className="clickable" onClick={() => setOpenKey(f.key)}>
                      {canLead && <td onClick={(e) => e.stopPropagation()}>{f.status === 'potential' && <input type="checkbox" aria-label={`${f.name} seç`} checked={picked.has(f.key)} onChange={(e) => pick([f.key], e.target.checked)} />}</td>}
                      <td style={{ minWidth: 240, maxWidth: 340 }}><div className="strong">{f.name}</div><div className="subtle">{[f.taxOffice, f.taxNumber].filter(Boolean).join(' · ')}</div></td>
                      <td className="nowrap"><Badge tone={FIRM_STATUS[f.status].tone}>{FIRM_STATUS[f.status].label}</Badge></td>
                      <td>{f.status === 'customer' && f.serviceIds.length ? <div className="row wrap gap-sm">{f.serviceIds.map((p) => <PackagePill key={p} pkg={pkgMap.get(p)} full />)}</div> : <span className="subtle">—</span>}</td>
                      <td className="nowrap">{f.city || '—'}</td>
                      <td style={{ maxWidth: 170 }}><div className="ellipsis" title={f.sector}>{f.sector || '—'}</div></td>
                      <td className="nowrap">{f.docs.length ? <><div className="num">{f.docs[0].docNo || '—'}</div><div className="subtle">{fmtDate(f.docs[0].docDate)}</div></> : <span className="subtle">Belge bilgisi yok</span>}</td>
                      <td className="right num">{f.docs.length || '—'}</td>
                      <td className="right num nowrap">{usd(f.exportUsd || undefined)}</td>
                      <td className="right num nowrap">{usd(f.importUsd || undefined)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination {...pg} />
          {canEdit && list.length > 0 && <div style={{ padding: '0 16px 14px' }}><button className="btn btn-danger-ghost btn-sm" onClick={() => void clear()}><Trash2 size={14} /> Yüklenen listeyi sil</button></div>}
        </>}
      </div>

      <ImportModal open={importing} onClose={() => setImporting(false)} defs={[def]} bookPlan={(book) => planMinistryBook(book, code, applyHolderList)} title={`${cert.short} sahibi firmaları içe aktar`}
        subtitle="Bakanlıktan indirdiğiniz dosyayı her ay olduğu gibi yükleyin. Mevcut firmalar kalır ve tekrar açılmaz (Belge No, yoksa vergi no ile eşleşir); yalnızca yeniler eklenir." />

      <Modal open={!!opened && !edit} onClose={() => setOpenKey('')} size="lg" title={opened?.name ?? ''} subtitle={opened ? [opened.taxOffice, opened.taxNumber].filter(Boolean).join(' · ') : undefined}
        footer={opened && <>
          {canEdit && <button className="btn btn-secondary" onClick={() => setEdit({ ...EMPTY, companyName: opened.name, address: opened.address, taxOffice: opened.taxOffice, taxNumber: opened.taxNumber, sector: opened.sector })}><Plus size={15} /> Belge ekle</button>}
          {opened.crm ? <button className="btn btn-primary" onClick={() => navigate(`/${opened.crm!.type === 'customer' ? 'customers' : 'leads'}/${opened.crm!.id}`)}>{opened.crm.type === 'customer' ? 'Müşteri kartını aç' : 'Aday kartını aç'}</button>
            : canLead && <button className="btn btn-primary" onClick={() => follow([opened])}><Target size={15} /> Takibe al</button>}
        </>}>
        {opened && <>
          <div style={{ marginBottom: 8 }}><Badge tone={FIRM_STATUS[opened.status].tone}>{FIRM_STATUS[opened.status].label}</Badge></div>
          <div>{opened.address || 'Adres yok'}</div>
          <div className="subtle" style={{ margin: '4px 0 14px' }}>{opened.sector}</div>
          {opened.crm && <div style={{ marginBottom: 14 }}><div className="label">{opened.status === 'customer' ? 'Bizden aldığı hizmetler' : 'İlgilendiği hizmetler'}</div>{opened.serviceIds.length ? opened.serviceIds.map((p) => pkgMap.get(p)?.name).filter(Boolean).join(', ') : <span className="subtle">Yok</span>}</div>}
          <div className="label">Sahip olduğu {cert.short} belgeleri</div>
          {opened.docs.length === 0 && <div className="subtle">Belge bilgisi girilmemiş; sertifika, firma kartında işaretli.</div>}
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
    <Modal open onClose={onClose} title={value.id ? 'Kaydı düzenle' : value.companyName ? 'Belge ekle' : 'Firma ekle'} footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Kaydet</button></>}>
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
