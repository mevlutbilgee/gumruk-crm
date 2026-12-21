import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, FileSpreadsheet, FileText, Landmark, Pencil, Plus, Rows3, Search, Trash2, Upload, Wallet } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import { INVOICE_SCENARIOS } from '@/lib/constants';
import { useQueryFilters } from '@/lib/hooks';
import { accountOptions, accountPath, buildAccounts, exportInvoicesXlsx, exportReceiptsXlsx } from '@/lib/finance';
import { cx, fmtDate, fmtMoney, matches, today } from '@/lib/utils';
import type { Invoice, Receipt } from '@/data/types';
import { Badge, EmptyState, FilterToggle, PageHeader, useCardTable, Pagination, SortTh, StatCard, usePagination, useConfirm, useSort, useToast } from '@/components/ui';
import { InvoiceModal, ReceiptModal } from '@/components/FinanceModals';
import { ExcelMenu } from '@/components/ExcelMenu';

/** Kayıt → cari anahtarı ve görünen ad (eşleşmemişler alıcı adına göre gruplanır). */
function useAccountLookup() {
  const customers = useDb((d) => d.customers);
  const invoices = useDb((d) => d.invoices);
  const receipts = useDb((d) => d.receipts);
  return useMemo(() => {
    const byId = new Map<string, { key: string; name: string; matched: boolean }>();
    for (const a of buildAccounts(customers, invoices, receipts)) {
      a.invoices.forEach((i) => byId.set(i.id, { key: a.key, name: a.name, matched: !!a.customerId }));
      a.receipts.forEach((r) => byId.set(r.id, { key: a.key, name: a.name, matched: !!a.customerId }));
    }
    return byId;
  }, [customers, invoices, receipts]);
}

function FinanceActions({ base, label, onNew, exportFn, editPerm }: { base: string; label: string; onNew: () => void; exportFn: () => void; editPerm: 'invoices.edit' | 'receipts.edit' }) {
  const { can } = usePermissions();
  return <>
    {can('export.data') && <button className="btn btn-secondary" onClick={exportFn}><FileSpreadsheet size={16} /> Excel</button>}
    {can(editPerm) && <>
      <Link to={`${base}/import`} className="btn btn-secondary"><Upload size={16} /> İçe Aktar</Link>
      <Link to={`${base}/bulk`} className="btn btn-secondary"><Rows3 size={16} /> Toplu Ekle</Link>
      <button className="btn btn-primary" onClick={onNew}><Plus size={16} /> {label}</button>
    </>}
  </>;
}

const INV_KEYS = ['q', 'from', 'to', 'scenario', 'match'] as const;

export function Invoices() {
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const invoices = useDb((d) => d.invoices);
  const lookup = useAccountLookup();
  const { values: f, set } = useQueryFilters(INV_KEYS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const cardRef = useCardTable();
  const filterCount = Object.entries(f).filter(([k, v]) => v && !['q', 'view', 'show', 'status', 'asof', 'sort'].includes(k)).length;
  const [edit, setEdit] = useState<{ item?: Invoice; opening?: boolean } | null>(null);
  const T = today();

  const scenarios = useMemo(() => [...new Set([...INVOICE_SCENARIOS, ...invoices.map((i) => i.scenario).filter(Boolean) as string[]])], [invoices]);
  const filtered = useMemo(() => invoices.filter((i) => {
    const acc = lookup.get(i.id);
    return matches(f.q, i.buyerName, i.invoiceNo, acc?.name) && (!f.from || i.invoiceDate >= f.from) && (!f.to || i.invoiceDate <= f.to)
      && (!f.scenario || (f.scenario === 'DEVIR' ? i.kind === 'opening' : i.scenario === f.scenario))
      && (!f.match || (f.match === 'unmatched' ? !acc?.matched : !!acc?.matched));
  }), [invoices, lookup, f.q, f.from, f.to, f.scenario, f.match]);
  const { sorted, sort, toggle } = useSort(filtered, { key: 'date', dir: 'desc' }, {
    date: (i) => i.invoiceDate, no: (i) => i.invoiceNo, name: (i) => lookup.get(i.id)?.name ?? i.buyerName, amount: (i) => i.amount,
  });
  const pg = usePagination(sorted, 25);
  const total = filtered.reduce((s, i) => s + i.amount, 0);
  const month = invoices.filter((i) => i.kind === 'invoice' && i.invoiceDate.slice(0, 7) === T.slice(0, 7));
  const unmatched = invoices.filter((i) => !lookup.get(i.id)?.matched);

  const remove = async (i: Invoice) => {
    if (await confirm({ title: 'Fatura silinsin mi?', message: <>{i.invoiceNo || 'Devir bakiyesi'} · {i.buyerName} · {fmtMoney(i.amount, true)}</>, confirmText: 'Sil', danger: true })) {
      actions.deleteInvoice(i.id); toast('Fatura silindi.');
    }
  };

  return (
    <>
      <PageHeader title="Faturalar" description="Kesilen faturalar cari hesaplara borç olarak işlenir. e-Fatura portalının Excel çıktısını doğrudan içe aktarabilirsiniz."
        actions={<><ExcelMenu sheet="invoices" />{<FinanceActions editPerm="invoices.edit" base="/finance/invoices" label="Yeni Fatura" onNew={() => setEdit({})}
          exportFn={() => exportInvoicesXlsx(sorted, (i) => i.buyerName).catch(() => toast('Excel oluşturulamadı.', 'error'))} />}</>} />
      <div className="grid grid-4" style={{ marginBottom: 20 }}>
        <StatCard label="Fatura toplamı (filtre)" value={fmtMoney(total)} icon={<FileText size={18} />} tone="primary" meta={`${filtered.length} kayıt`} />
        <StatCard label="Bu ay kesilen" value={fmtMoney(month.reduce((s, i) => s + i.amount, 0))} icon={<CalendarDays size={18} />} tone="info" meta={`${month.length} fatura`} />
        <StatCard label="Devir bakiyeleri" value={fmtMoney(invoices.filter((i) => i.kind === 'opening').reduce((s, i) => s + i.amount, 0))} icon={<Wallet size={18} />} tone="purple"
          meta={can('invoices.edit') ? <button className="link-btn" onClick={() => setEdit({ opening: true })}>Devir ekle →</button> : undefined} />
        <StatCard label="Müşteriyle eşleşmemiş" value={String(unmatched.length)} icon={<Landmark size={18} />} tone="warning"
          meta={unmatched.length ? <button className="link-btn" onClick={() => set('match', 'unmatched')}>Göster →</button> : 'Tümü eşleşti'} />
      </div>
      <div className="card">
        <div className={cx('filters filters--collapsible', filtersOpen && 'open')}>
          <FilterToggle open={filtersOpen} onToggle={() => setFiltersOpen((v) => !v)} count={filterCount} />
          <div className="filters__search"><Search size={15} /><input className="input" placeholder="Alıcı adı veya fatura no…" value={f.q} onChange={(e) => set('q', e.target.value)} /></div>
          <select className="select" value={f.scenario} onChange={(e) => set('scenario', e.target.value)}>
            <option value="">Tüm senaryolar</option>{scenarios.map((s) => <option key={s}>{s}</option>)}<option value="DEVIR">Devir bakiyesi</option>
          </select>
          <select className="select" value={f.match} onChange={(e) => set('match', e.target.value)}>
            <option value="">Tüm alıcılar</option><option value="matched">Müşteriyle eşleşen</option><option value="unmatched">Eşleşmemiş</option>
          </select>
          <div className="date-range" title="Fatura tarihi aralığı">
            <input type="date" className="input" value={f.from} onChange={(e) => set('from', e.target.value)} />
            <span className="subtle">–</span>
            <input type="date" className="input" value={f.to} onChange={(e) => set('to', e.target.value)} />
          </div>
        </div>
        {sorted.length === 0 ? <EmptyState icon={<FileText size={24} />} title="Fatura bulunamadı" text={invoices.length ? undefined : 'Faturaları Excel’den içe aktarın veya tek tek ekleyin.'} /> : (
          <>
            <div className="table-wrap">
              <table ref={cardRef} className="table table--cards">
                <thead><tr>
                  <SortTh k="name" sort={sort} toggle={toggle}>Alıcı Adı</SortTh>
                  <SortTh k="no" sort={sort} toggle={toggle}>Fatura Numarası</SortTh>
                  <SortTh k="date" sort={sort} toggle={toggle}>Fatura Tarihi</SortTh>
                  <th>Oluşturma Tarihi</th>
                  <th>Senaryo</th>
                  <SortTh k="amount" sort={sort} toggle={toggle} className="right">Tutar</SortTh>
                  {can('invoices.edit') && <th aria-label="İşlemler" />}
                </tr></thead>
                <tbody>
                  {pg.slice.map((i) => {
                    const acc = lookup.get(i.id);
                    return (
                      <tr key={i.id}>
                        <td>
                          {acc ? <Link to={accountPath(acc.key)} className="strong">{i.buyerName}</Link> : i.buyerName}
                          {acc && !acc.matched && <> <Badge tone="warning">Eşleşmemiş</Badge></>}
                          {acc && acc.name !== i.buyerName && acc.matched && <div className="subtle" style={{ fontSize: 12 }}>Cari: {acc.name}</div>}
                        </td>
                        <td className="num nowrap">{i.kind === 'opening' ? <Badge tone="purple">Devir</Badge> : i.invoiceNo}</td>
                        <td className="num nowrap">{fmtDate(i.invoiceDate)}</td>
                        <td className="num nowrap muted">{fmtDate(i.createdDate)}</td>
                        <td className="muted">{i.kind === 'opening' ? (i.note ?? '—') : i.scenario ?? '—'}</td>
                        <td className={cx('right num strong', i.amount < 0 && 'text-success')}>{fmtMoney(i.amount, true)}</td>
                        {can('invoices.edit') && (
                          <td className="right nowrap">
                            <button className="btn btn-ghost btn-icon btn-sm" aria-label="Düzenle" onClick={() => setEdit({ item: i })}><Pencil size={14} /></button>
                            <button className="btn btn-ghost btn-icon btn-sm" aria-label="Sil" onClick={() => remove(i)}><Trash2 size={14} /></button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination {...pg} />
          </>
        )}
      </div>
      {edit && <InvoiceModal open onClose={() => setEdit(null)} initial={edit.item} opening={edit.opening} />}
    </>
  );
}

const RC_KEYS = ['q', 'from', 'to', 'account', 'match'] as const;

export function Receipts() {
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const receipts = useDb((d) => d.receipts);
  const lookup = useAccountLookup();
  const { values: f, set } = useQueryFilters(RC_KEYS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const cardRef = useCardTable();
  const filterCount = Object.entries(f).filter(([k, v]) => v && !['q', 'view', 'show', 'status', 'asof', 'sort'].includes(k)).length;
  const [edit, setEdit] = useState<{ item?: Receipt } | null>(null);
  const T = today();
  const accounts = useMemo(() => accountOptions(receipts), [receipts]);

  const filtered = useMemo(() => receipts.filter((r) => {
    const acc = lookup.get(r.id);
    return matches(f.q, r.payerName, acc?.name) && (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to)
      && (!f.account || (f.account === '-' ? !r.account : r.account === f.account))
      && (!f.match || (f.match === 'unmatched' ? !acc?.matched : !!acc?.matched));
  }), [receipts, lookup, f.q, f.from, f.to, f.account, f.match]);
  const { sorted, sort, toggle } = useSort(filtered, { key: 'date', dir: 'desc' }, {
    date: (r) => r.date, name: (r) => lookup.get(r.id)?.name ?? r.payerName, amount: (r) => r.amount, account: (r) => r.account ?? '',
  });
  const pg = usePagination(sorted, 25);
  const total = filtered.reduce((s, r) => s + r.amount, 0);
  const month = receipts.filter((r) => r.date.slice(0, 7) === T.slice(0, 7));
  // Hesap bazında toplam (filtreye göre)
  const byAccount = useMemo(() => {
    const m = new Map<string, { n: number; sum: number }>();
    filtered.forEach((r) => { const k = r.account || 'Belirtilmemiş'; const x = m.get(k) ?? { n: 0, sum: 0 }; x.n++; x.sum += r.amount; m.set(k, x); });
    return [...m.entries()].sort((a, b) => b[1].sum - a[1].sum);
  }, [filtered]);

  const remove = async (r: Receipt) => {
    if (await confirm({ title: 'Tahsilat silinsin mi?', message: <>{r.payerName} · {fmtDate(r.date)} · {fmtMoney(r.amount, true)}</>, confirmText: 'Sil', danger: true })) {
      actions.deleteReceipt(r.id); toast('Tahsilat silindi.');
    }
  };

  return (
    <>
      <PageHeader title="Tahsilatlar" description="Firmalardan gelen ödemeler cari bakiyeden düşülür. Firma ödemeleri takibi Excel’inizi doğrudan içe aktarabilirsiniz."
        actions={<><ExcelMenu sheet="receipts" />{<FinanceActions editPerm="receipts.edit" base="/finance/receipts" label="Yeni Tahsilat" onNew={() => setEdit({})}
          exportFn={() => exportReceiptsXlsx(sorted, (r) => r.payerName).catch(() => toast('Excel oluşturulamadı.', 'error'))} />}</>} />
      <div className="grid grid-3" style={{ marginBottom: 20 }}>
        <StatCard label="Tahsilat toplamı (filtre)" value={fmtMoney(total)} icon={<Wallet size={18} />} tone="success" meta={`${filtered.length} ödeme`} />
        <StatCard label="Bu ay gelen" value={fmtMoney(month.reduce((s, r) => s + r.amount, 0))} icon={<CalendarDays size={18} />} tone="primary" meta={`${month.length} ödeme`} />
        <div className="card acct-banks">
          <div className="subtle" style={{ marginBottom: 6 }}>Hesaplara göre</div>
          {byAccount.slice(0, 4).map(([k, v]) => (
            <button key={k} className={cx('acct-bank', f.account === k && 'active')} onClick={() => set('account', f.account === k ? '' : k === 'Belirtilmemiş' ? '-' : k)}>
              <span><Landmark size={14} /> {k}</span><b className="num">{fmtMoney(v.sum)}</b>
            </button>
          ))}
          {byAccount.length === 0 && <div className="subtle">—</div>}
        </div>
      </div>
      <div className="card">
        <div className={cx('filters filters--collapsible', filtersOpen && 'open')}>
          <FilterToggle open={filtersOpen} onToggle={() => setFiltersOpen((v) => !v)} count={filterCount} />
          <div className="filters__search"><Search size={15} /><input className="input" placeholder="Firma adı…" value={f.q} onChange={(e) => set('q', e.target.value)} /></div>
          <select className="select" value={f.account} onChange={(e) => set('account', e.target.value)}>
            <option value="">Tüm hesaplar</option>{accounts.map((a) => <option key={a}>{a}</option>)}<option value="-">Hesap belirtilmemiş</option>
          </select>
          <select className="select" value={f.match} onChange={(e) => set('match', e.target.value)}>
            <option value="">Tüm firmalar</option><option value="matched">Müşteriyle eşleşen</option><option value="unmatched">Eşleşmemiş</option>
          </select>
          <div className="date-range" title="Ödeme tarihi aralığı">
            <input type="date" className="input" value={f.from} onChange={(e) => set('from', e.target.value)} />
            <span className="subtle">–</span>
            <input type="date" className="input" value={f.to} onChange={(e) => set('to', e.target.value)} />
          </div>
        </div>
        {sorted.length === 0 ? <EmptyState icon={<Wallet size={24} />} title="Tahsilat bulunamadı" text={receipts.length ? undefined : 'Gelen ödemeleri Excel’den içe aktarın veya tek tek ekleyin.'} /> : (
          <>
            <div className="table-wrap">
              <table ref={cardRef} className="table table--cards">
                <thead><tr>
                  <SortTh k="name" sort={sort} toggle={toggle}>Firma</SortTh>
                  <SortTh k="amount" sort={sort} toggle={toggle} className="right">Miktar</SortTh>
                  <SortTh k="date" sort={sort} toggle={toggle}>Ödeme tarihi</SortTh>
                  <SortTh k="account" sort={sort} toggle={toggle}>Ödenen hesap</SortTh>
                  <th>Açıklama</th>
                  {can('receipts.edit') && <th aria-label="İşlemler" />}
                </tr></thead>
                <tbody>
                  {pg.slice.map((r) => {
                    const acc = lookup.get(r.id);
                    return (
                      <tr key={r.id}>
                        <td>
                          {acc ? <Link to={accountPath(acc.key)} className="strong">{r.payerName}</Link> : r.payerName}
                          {acc && !acc.matched && <> <Badge tone="warning">Eşleşmemiş</Badge></>}
                          {acc && acc.name !== r.payerName && <div className="subtle" style={{ fontSize: 12 }}>Cari: {acc.name}</div>}
                        </td>
                        <td className="right num strong text-success">{fmtMoney(r.amount, true)}</td>
                        <td className="num nowrap">{fmtDate(r.date)}</td>
                        <td>{r.account ?? <span className="subtle">—</span>}</td>
                        <td className="muted">{r.note ?? ''}</td>
                        {can('receipts.edit') && (
                          <td className="right nowrap">
                            <button className="btn btn-ghost btn-icon btn-sm" aria-label="Düzenle" onClick={() => setEdit({ item: r })}><Pencil size={14} /></button>
                            <button className="btn btn-ghost btn-icon btn-sm" aria-label="Sil" onClick={() => remove(r)}><Trash2 size={14} /></button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination {...pg} />
          </>
        )}
      </div>
      {edit && <ReceiptModal open onClose={() => setEdit(null)} initial={edit.item} />}
    </>
  );
}
