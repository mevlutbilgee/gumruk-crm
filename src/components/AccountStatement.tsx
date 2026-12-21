import { useMemo, useState } from 'react';
import { FileSpreadsheet, Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import { actions, usePermissions } from '@/data/store';
import { type Account, buildStatement, exportStatementXlsx } from '@/lib/finance';
import { cx, fmtDate, fmtMoney } from '@/lib/utils';
import type { Invoice, Receipt } from '@/data/types';
import { Badge, EmptyState, useConfirm, useToast } from './ui';
import { InvoiceModal, LinkAccountModal, ReceiptModal } from './FinanceModals';

type Edit =
  | { kind: 'invoice'; item?: Invoice; opening?: boolean }
  | { kind: 'receipt'; item?: Receipt }
  | null;

const TYPE_LABEL = { opening: { label: 'Devir', tone: 'purple' }, invoice: { label: 'Fatura', tone: 'primary' }, receipt: { label: 'Tahsilat', tone: 'success' } } as const;

/** Cari ekstre: özet, tarih itibariyle filtre, hareket tablosu ve Excel çıktısı. */
export default function AccountStatement({ account, customerId, name, asOf, onAsOf, onLinked }: {
  account: Account | null; customerId?: string; name: string; asOf: string; onAsOf: (v: string) => void; onLinked?: (customerId: string) => void;
}) {
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const [edit, setEdit] = useState<Edit>(null);
  const [linking, setLinking] = useState(false);
  const canEdit = can('invoices.edit') || can('receipts.edit');
  const rows = useMemo(() => (account ? buildStatement(account) : []), [account]);
  const a = account ?? { opening: 0, invoiced: 0, paid: 0, balance: 0, invoices: [], receipts: [], names: [], key: '', name };

  const remove = async (r: (typeof rows)[number]) => {
    const what = r.type === 'receipt' ? 'tahsilat' : r.type === 'opening' ? 'devir bakiyesi' : `${r.doc} numaralı fatura`;
    if (!(await confirm({ title: 'Kayıt silinsin mi?', message: <>{fmtDate(r.date)} tarihli {fmtMoney(r.debit || r.credit, true)} tutarındaki {what} silinecek.</>, confirmText: 'Sil', danger: true }))) return;
    if (r.type === 'receipt') actions.deleteReceipt(r.id); else actions.deleteInvoice(r.id);
    toast('Kayıt silindi.');
  };

  return (
    <div className="card">
      <div className="acct-toolbar">
        <label className="row gap-sm acct-asof">
          <span className="subtle nowrap">Tarih itibariyle</span>
          <input type="date" className="input" value={asOf} onChange={(e) => e.target.value && onAsOf(e.target.value)} />
        </label>
        <div className="row wrap gap-sm">
          {account && <button className="btn btn-secondary btn-sm" onClick={() => exportStatementXlsx(account, asOf).catch(() => toast('Excel oluşturulamadı.', 'error'))}><FileSpreadsheet size={15} /> Excel ekstre</button>}
          {canEdit && <>
            <button className="btn btn-secondary btn-sm" onClick={() => setEdit({ kind: 'invoice' })}><Plus size={15} /> Fatura</button>
            <button className="btn btn-secondary btn-sm" onClick={() => setEdit({ kind: 'receipt' })}><Plus size={15} /> Tahsilat</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setEdit({ kind: 'invoice', opening: true })}><Plus size={15} /> Devir bakiyesi</button>
            {!customerId && account && <button className="btn btn-primary btn-sm" onClick={() => setLinking(true)}><Link2 size={15} /> Müşteriye bağla</button>}
          </>}
        </div>
      </div>

      <div className="acct-summary">
        {a.opening !== 0 && <div><span className="subtle">Devir</span><b className="num">{fmtMoney(a.opening, true)}</b></div>}
        <div><span className="subtle">Fatura toplamı</span><b className="num">{fmtMoney(a.invoiced, true)}</b><span className="subtle">{a.invoices.filter((i) => i.kind === 'invoice').length} fatura</span></div>
        <div><span className="subtle">Ödeme toplamı</span><b className="num text-success">{fmtMoney(a.paid, true)}</b><span className="subtle">{a.receipts.length} tahsilat</span></div>
        <div className="acct-summary__bal">
          <span className="subtle">Bakiye</span>
          <b className={cx('num', a.balance > 0 ? 'text-danger' : a.balance < 0 ? 'text-success' : '')}>{fmtMoney(a.balance, true)}</b>
          <span className="subtle">{a.balance > 0 ? 'Alacağımız var' : a.balance < 0 ? 'Fazla ödeme (müşteri alacaklı)' : 'Kapalı'}</span>
        </div>
      </div>
      {a.names.length > 1 && <div className="acct-names subtle">Dosyalardaki yazımlar: {a.names.join(' · ')}</div>}

      {rows.length === 0 ? <EmptyState title="Hareket yok" text={`${fmtDate(asOf)} tarihine kadar fatura veya tahsilat kaydı bulunmuyor.`} /> : (
        <div className="table-wrap">
          <table className="table acct-table">
            <thead><tr>
              <th>Tarih</th><th>İşlem</th><th>Belge no</th><th>Açıklama / Hesap</th>
              <th className="right">Borç (Fatura)</th><th className="right">Alacak (Ödeme)</th><th className="right">Bakiye</th>
              {canEdit && <th aria-label="İşlemler" />}
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="num nowrap">{fmtDate(r.date)}</td>
                  <td><Badge tone={TYPE_LABEL[r.type].tone}>{TYPE_LABEL[r.type].label}</Badge></td>
                  <td className="num nowrap">{r.type === 'invoice' ? r.doc : '—'}</td>
                  <td className="muted">{r.detail || '—'}</td>
                  <td className="right num">{r.debit ? fmtMoney(r.debit, true) : ''}</td>
                  <td className="right num text-success">{r.credit ? fmtMoney(r.credit, true) : ''}</td>
                  <td className={cx('right num strong', r.balance > 0 ? '' : 'text-success')}>{fmtMoney(r.balance, true)}</td>
                  {canEdit && (
                    <td className="right nowrap">
                      <button className="btn btn-ghost btn-icon btn-sm" aria-label="Düzenle"
                        onClick={() => setEdit(r.type === 'receipt' ? { kind: 'receipt', item: r.source as Receipt } : { kind: 'invoice', item: r.source as Invoice })}><Pencil size={14} /></button>
                      <button className="btn btn-ghost btn-icon btn-sm" aria-label="Sil" onClick={() => remove(r)}><Trash2 size={14} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot><tr>
              <td colSpan={4} className="strong">Toplam</td>
              <td className="right num strong">{fmtMoney(a.opening + a.invoiced, true)}</td>
              <td className="right num strong text-success">{fmtMoney(a.paid, true)}</td>
              <td className="right num strong">{fmtMoney(a.balance, true)}</td>
              {canEdit && <td />}
            </tr></tfoot>
          </table>
        </div>
      )}

      {edit?.kind === 'invoice' && <InvoiceModal open onClose={() => setEdit(null)} initial={edit.item} opening={edit.opening} customerId={customerId} defaultName={name} />}
      {edit?.kind === 'receipt' && <ReceiptModal open onClose={() => setEdit(null)} initial={edit.item} customerId={customerId} defaultName={name} />}
      {linking && <LinkAccountModal account={account} onClose={() => setLinking(false)} onLinked={onLinked} />}
    </div>
  );
}
