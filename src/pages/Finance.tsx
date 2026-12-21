import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, FileSpreadsheet, Link2, Scale, Search, Upload } from 'lucide-react';
import { useDb, usePermissions } from '@/data/store';
import { listHref, useQueryFilters } from '@/lib/hooks';
import { type Account, accountPath, buildAccounts, exportBalancesXlsx } from '@/lib/finance';
import { cx, fmtDate, fmtMoney, matches, today } from '@/lib/utils';
import { Badge, EmptyState, FilterToggle, PageHeader, useCardTable, Pagination, Segmented, SortTh, StatCard, usePagination, useSort, useToast } from '@/components/ui';
import AccountStatement from '@/components/AccountStatement';
import { LinkAccountModal } from '@/components/FinanceModals';
import { ExcelMenu } from '@/components/ExcelMenu';

const KEYS = ['q', 'asof', 'show'] as const;
type Show = '' | 'debt' | 'credit' | 'unmatched' | 'all';

export function useAccounts(asOf: string) {
  const customers = useDb((d) => d.customers);
  const invoices = useDb((d) => d.invoices);
  const receipts = useDb((d) => d.receipts);
  return useMemo(() => buildAccounts(customers, invoices, receipts, asOf), [customers, invoices, receipts, asOf]);
}

/** Cari Bakiye: alıcı bazında fatura toplamı, ödeme toplamı ve fark. */
export default function Finance() {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const toast = useToast();
  const { values: f, set } = useQueryFilters(KEYS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const cardRef = useCardTable();
  const filterCount = Object.entries(f).filter(([k, v]) => v && !['q', 'view', 'show', 'status', 'asof', 'sort'].includes(k)).length;
  const asOf = f.asof || today();
  const show = (f.show || '') as Show;
  const accounts = useAccounts(asOf);
  const [linking, setLinking] = useState<Account | null>(null);

  const filtered = useMemo(() => accounts.filter((a) =>
    matches(f.q, a.name, ...a.names) &&
    (show === 'all' || (show === '' ? Math.abs(a.balance) >= 0.01 : show === 'debt' ? a.balance >= 0.01 : show === 'credit' ? a.balance <= -0.01 : !a.customerId)),
  ), [accounts, f.q, show]);
  const { sorted, sort, toggle } = useSort(filtered, { key: 'balance', dir: 'desc' }, {
    name: (a) => a.name, invoiced: (a) => a.opening + a.invoiced, paid: (a) => a.paid, balance: (a) => a.balance,
    lastInvoice: (a) => a.lastInvoice ?? '', lastPayment: (a) => a.lastPayment ?? '',
  });
  const pg = usePagination(sorted, 20);

  const sum = (arr: Account[], fn: (a: Account) => number) => arr.reduce((s, a) => s + fn(a), 0);
  const totalInv = sum(accounts, (a) => a.opening + a.invoiced);
  const totalPaid = sum(accounts, (a) => a.paid);
  const debtors = accounts.filter((a) => a.balance >= 0.01);
  const credit = accounts.filter((a) => a.balance <= -0.01);
  const unmatched = accounts.filter((a) => !a.customerId);
  const isToday = asOf === today();

  return (
    <>
      <PageHeader title="Cari Bakiye"
        description={`Kesilen faturalar ve gelen ödemelere göre müşteri bazında bakiye · ${isToday ? 'bugün' : fmtDate(asOf)} itibariyle`}
        actions={<>
          <ExcelMenu sheet="balance" />
          {can('export.data') && <button className="btn btn-secondary" onClick={() => exportBalancesXlsx(sorted, asOf).catch(() => toast('Excel oluşturulamadı.', 'error'))}><FileSpreadsheet size={16} /> Excel</button>}
          {(can('invoices.edit') || can('receipts.edit')) && <>
            <Link to="/finance/invoices/import" className="btn btn-secondary"><Upload size={16} /> Fatura içe aktar</Link>
            <Link to="/finance/receipts/import" className="btn btn-secondary"><Upload size={16} /> Ödeme içe aktar</Link>
          </>}
        </>} />

      <div className="grid grid-4" style={{ marginBottom: 20 }}>
        <StatCard label="Fatura toplamı" value={fmtMoney(totalInv)} icon={<ArrowUpCircle size={18} />} tone="primary" meta={<Link to="/finance/invoices">Faturalar →</Link>} />
        <StatCard label="Ödeme toplamı" value={fmtMoney(totalPaid)} icon={<ArrowDownCircle size={18} />} tone="success" meta={<Link to="/finance/receipts">Tahsilatlar →</Link>} />
        <StatCard label="Açık bakiye (alacak)" value={fmtMoney(sum(debtors, (a) => a.balance))} icon={<Scale size={18} />} tone="danger"
          meta={<>{debtors.length} cari{credit.length > 0 && <> · {credit.length} fazla ödeme ({fmtMoney(-sum(credit, (a) => a.balance))})</>}</>} />
        <StatCard label="Eşleşmemiş cari" value={String(unmatched.length)} icon={<AlertTriangle size={18} />} tone="warning"
          meta={unmatched.length ? <button className="link-btn" onClick={() => set('show', 'unmatched')}>Müşteriye bağla →</button> : 'Tümü müşterilere bağlı'} />
      </div>

      <div className="card">
        <div className={cx('filters filters--collapsible', filtersOpen && 'open')}>
          <FilterToggle open={filtersOpen} onToggle={() => setFiltersOpen((v) => !v)} count={filterCount} />
          <div className="filters__search"><Search size={15} /><input className="input" placeholder="Alıcı / firma adı…" value={f.q} onChange={(e) => set('q', e.target.value)} /></div>
          <Segmented value={show} onChange={(v) => set('show', v)} options={[
            { value: '', label: 'Bakiyesi olan' }, { value: 'debt', label: 'Borçlu' }, { value: 'credit', label: 'Alacaklı' },
            { value: 'unmatched', label: `Eşleşmemiş${unmatched.length ? ` (${unmatched.length})` : ''}` }, { value: 'all', label: 'Tümü' },
          ]} />
          <label className="row gap-sm" title="Bu tarihe kadarki hareketler hesaplanır">
            <span className="subtle nowrap">Tarih itibariyle</span>
            <input type="date" className="input" value={asOf} onChange={(e) => set('asof', e.target.value === today() ? '' : e.target.value)} />
          </label>
        </div>
        {sorted.length === 0 ? (
          <EmptyState icon={<Scale size={24} />} title={accounts.length ? 'Bu filtrede cari yok' : 'Henüz fatura veya tahsilat yok'}
            text={accounts.length ? undefined : 'Faturaları ve gelen ödemeleri Excel’den içe aktararak başlayın.'} />
        ) : (
          <>
            <div className="table-wrap">
              <table ref={cardRef} className="table table--cards">
                <thead><tr>
                  <SortTh k="name" sort={sort} toggle={toggle}>Alıcı Adı</SortTh>
                  <SortTh k="invoiced" sort={sort} toggle={toggle} className="right">Fatura Toplamı</SortTh>
                  <SortTh k="paid" sort={sort} toggle={toggle} className="right">Ödeme Toplamı</SortTh>
                  <SortTh k="balance" sort={sort} toggle={toggle} className="right">Fark / Bakiye</SortTh>
                  <SortTh k="lastInvoice" sort={sort} toggle={toggle}>Son fatura</SortTh>
                  <SortTh k="lastPayment" sort={sort} toggle={toggle}>Son ödeme</SortTh>
                  <th aria-label="İşlem" />
                </tr></thead>
                <tbody>
                  {pg.slice.map((a) => (
                    <tr key={a.key} className="clickable" onClick={() => navigate(`${accountPath(a.key)}${f.asof ? `?asof=${f.asof}` : ''}`)}>
                      <td>
                        <div className="strong">{a.name}</div>
                        {!a.customerId && <Badge tone="warning">Müşteri kaydı yok</Badge>}
                        {a.names.length > 1 && <div className="subtle" style={{ fontSize: 12 }}>Ayrıca: {a.names.filter((n) => n !== a.name).join(' · ')}</div>}
                      </td>
                      <td className="right num">{fmtMoney(a.opening + a.invoiced, true)}</td>
                      <td className="right num text-success">{fmtMoney(a.paid, true)}</td>
                      <td className={cx('right num strong', a.balance > 0.009 ? 'text-danger' : a.balance < -0.009 ? 'text-success' : 'muted')}>{fmtMoney(a.balance, true)}</td>
                      <td className="num nowrap">{fmtDate(a.lastInvoice)}</td>
                      <td className="num nowrap">{fmtDate(a.lastPayment)}</td>
                      <td className="right" onClick={(e) => e.stopPropagation()}>
                        {!a.customerId && (can('invoices.edit') || can('receipts.edit')) && <button className="btn btn-ghost btn-sm" onClick={() => setLinking(a)}><Link2 size={14} /> Bağla</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr>
                  <td className="strong">Toplam ({sorted.length} cari)</td>
                  <td className="right num strong">{fmtMoney(sum(sorted, (a) => a.opening + a.invoiced), true)}</td>
                  <td className="right num strong text-success">{fmtMoney(sum(sorted, (a) => a.paid), true)}</td>
                  <td className="right num strong">{fmtMoney(sum(sorted, (a) => a.balance), true)}</td>
                  <td colSpan={3} />
                </tr></tfoot>
              </table>
            </div>
            <Pagination {...pg} />
          </>
        )}
      </div>
      <LinkAccountModal account={linking} onClose={() => setLinking(null)} />
    </>
  );
}

/** Tek bir carinin ekstresi (/finance/accounts/:key) */
export function AccountDetail() {
  const { key = '' } = useParams();
  const navigate = useNavigate();
  const { values: f, set } = useQueryFilters(['asof'] as const);
  const asOf = f.asof || today();
  const accounts = useAccounts(asOf);
  const customers = useDb((d) => d.customers);
  const decoded = decodeURIComponent(key);
  const account = accounts.find((a) => a.key === decoded) ?? null;
  const customerId = decoded.startsWith('c:') ? decoded.slice(2) : undefined;
  const customer = customerId ? customers.find((c) => c.id === customerId) : undefined;
  // Bağlandıktan sonra eski anahtar artık yok: müşteri carisine yönlendirilir
  const name = account?.name ?? customer?.companyName ?? '';

  if (!account && !customer) {
    return <div className="card"><EmptyState title="Cari bulunamadı" text="Kayıt müşteriye bağlanmış veya silinmiş olabilir." action={<Link to="/finance" className="btn btn-secondary">Cari bakiyeye dön</Link>} /></div>;
  }
  return (
    <>
      <PageHeader back={{ to: listHref('/finance'), label: 'Cari Bakiye' }} crumbs={<><Link to={listHref('/finance')}>Cari Bakiye</Link> / <span>{name}</span></>} title={name}
        description={customer ? <>Müşteri kartı: <Link to={`/customers/${customer.id}`}>{customer.companyName}</Link></> : 'Bu cari henüz bir müşteri kaydına bağlı değil.'} />
      <AccountStatement account={account} customerId={customerId} name={name} asOf={asOf} onAsOf={(v) => set('asof', v === today() ? '' : v)}
        onLinked={(id) => navigate(accountPath(`c:${id}`), { replace: true })} />
    </>
  );
}
