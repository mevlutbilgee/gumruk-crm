import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Link2, Save, UserPlus } from 'lucide-react';
import { actions, getDb, useDb, usePermissions } from '@/data/store';
import { INVOICE_SCENARIOS } from '@/lib/constants';
import { type Account, accountOptions, buildCustomerIndex, companyKey, matchCustomer, normalizeBankAccount } from '@/lib/finance';
import { parseFlexibleNumber } from '@/lib/bulk';
import { cx, fmtMoney, matches, today } from '@/lib/utils';
import type { Invoice, Receipt } from '@/data/types';
import { Field, Modal, useToast } from './ui';

/** Elle girilen firma adını kayıtlı müşteriye eşler (önce sabitlenen müşteri). */
function resolveCustomer(name: string, fixedId?: string) {
  if (fixedId) return fixedId;
  return matchCustomer(name, buildCustomerIndex(getDb().customers)).id;
}

function CustomerNameInput({ value, onChange, id, error }: { value: string; onChange: (v: string) => void; id: string; error?: string }) {
  const customers = useDb((d) => d.customers);
  const m = useMemo(() => (value.trim() ? matchCustomer(value, buildCustomerIndex(customers)) : null), [value, customers]);
  const matched = m?.id ? customers.find((c) => c.id === m.id) : undefined;
  return (
    <>
      <input className={cx('input', error && 'invalid')} list={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Müşteri seçin veya unvan yazın" />
      <datalist id={id}>{customers.map((c) => <option key={c.id} value={c.companyName} />)}</datalist>
      {value.trim() && (
        <span className="hint">{matched ? <>Cari: <b>{matched.companyName}</b></> : 'Kayıtlı müşteriyle eşleşmedi; cari bu adla açılır.'}</span>
      )}
    </>
  );
}

// ---------------- Fatura / devir ----------------
export function InvoiceModal({ open, onClose, initial, customerId, defaultName, opening }: {
  open: boolean; onClose: () => void; initial?: Invoice; customerId?: string; defaultName?: string; opening?: boolean;
}) {
  const toast = useToast();
  const isOpening = initial ? initial.kind === 'opening' : !!opening;
  const [f, setF] = useState(() => ({
    buyerName: initial?.buyerName ?? defaultName ?? '',
    invoiceNo: initial?.invoiceNo ?? '',
    invoiceDate: initial?.invoiceDate ?? today(),
    createdDate: initial?.createdDate ?? '',
    scenario: initial?.scenario ?? (isOpening ? '' : 'TICARIFATURA'),
    amount: initial ? String(initial.amount).replace('.', ',') : '',
    note: initial?.note ?? (isOpening ? `${Number(today().slice(0, 4)) - 1} yılından devreden bakiye` : ''),
  }));
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const fixedId = initial?.customerId ?? customerId;

  const save = () => {
    const e: Record<string, string> = {};
    const amount = parseFlexibleNumber(f.amount);
    if (!f.buyerName.trim()) e.buyerName = 'Alıcı adı zorunludur.';
    if (!isOpening && !f.invoiceNo.trim()) e.invoiceNo = 'Fatura numarası zorunludur.';
    const no = f.invoiceNo.replace(/\s+/g, '').toUpperCase();
    if (!isOpening && getDb().invoices.some((i) => i.invoiceNo === no && i.id !== initial?.id)) e.invoiceNo = 'Bu fatura numarası kayıtlı.';
    if (!f.invoiceDate) e.invoiceDate = 'Tarih zorunludur.';
    if (amount === null || amount === 0) e.amount = 'Geçerli bir tutar girin.';
    setErr(e);
    if (Object.keys(e).length) return;
    actions.saveInvoice({
      id: initial?.id, kind: isOpening ? 'opening' : 'invoice', customerId: resolveCustomer(f.buyerName, fixedId),
      buyerName: f.buyerName.trim(), invoiceNo: isOpening ? '' : no, invoiceDate: f.invoiceDate, createdDate: f.createdDate || undefined,
      scenario: isOpening ? undefined : f.scenario.trim().toUpperCase().replace(/[İ]/g, 'I') || undefined, amount: Math.round(amount! * 100) / 100,
      note: f.note.trim() || undefined,
    });
    toast(initial ? 'Kayıt güncellendi.' : isOpening ? 'Devir bakiyesi eklendi.' : 'Fatura eklendi.');
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={initial ? (isOpening ? 'Devir bakiyesini düzenle' : 'Faturayı düzenle') : isOpening ? 'Devir (açılış) bakiyesi' : 'Yeni fatura'}
      subtitle={isOpening ? 'Önceki dönemden kalan borç; cari bakiyeye eklenir.' : 'Kesilen fatura cariye borç olarak işlenir.'}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}><Save size={16} /> Kaydet</button></>}>
      <div className="form-grid">
        <Field label="Alıcı adı" required error={err.buyerName} className="span-2">
          {fixedId && !initial
            ? <input className="input" value={f.buyerName} onChange={(e) => set('buyerName', e.target.value)} />
            : <CustomerNameInput id="inv-buyers" value={f.buyerName} onChange={(v) => set('buyerName', v)} error={err.buyerName} />}
        </Field>
        {!isOpening && <Field label="Fatura numarası" required error={err.invoiceNo}><input className={cx('input', err.invoiceNo && 'invalid')} value={f.invoiceNo} onChange={(e) => set('invoiceNo', e.target.value)} placeholder="MCN2026000000001" /></Field>}
        <Field label={isOpening ? 'Devir tarihi' : 'Fatura tarihi'} required error={err.invoiceDate}><input type="date" className="input" value={f.invoiceDate} onChange={(e) => set('invoiceDate', e.target.value)} /></Field>
        {!isOpening && <Field label="Oluşturma tarihi"><input type="date" className="input" value={f.createdDate} onChange={(e) => set('createdDate', e.target.value)} /></Field>}
        {!isOpening && (
          <Field label="Senaryo">
            <input className="input" list="inv-scenarios" value={f.scenario} onChange={(e) => set('scenario', e.target.value)} />
            <datalist id="inv-scenarios">{INVOICE_SCENARIOS.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
        )}
        <Field label="Tutar (₺)" required error={err.amount} hint={!isOpening ? 'İade faturası için eksi yazın.' : undefined}>
          <input className={cx('input num', err.amount && 'invalid')} inputMode="decimal" value={f.amount} onChange={(e) => set('amount', e.target.value)} placeholder="11.000,00" />
        </Field>
        {isOpening && <Field label="Açıklama" className="span-2"><input className="input" value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>}
      </div>
    </Modal>
  );
}

// ---------------- Tahsilat ----------------
export function ReceiptModal({ open, onClose, initial, customerId, defaultName }: {
  open: boolean; onClose: () => void; initial?: Receipt; customerId?: string; defaultName?: string;
}) {
  const toast = useToast();
  const receipts = useDb((d) => d.receipts);
  const accounts = useMemo(() => accountOptions(receipts), [receipts]);
  const [f, setF] = useState(() => ({
    payerName: initial?.payerName ?? defaultName ?? '',
    amount: initial ? String(initial.amount).replace('.', ',') : '',
    date: initial?.date ?? today(),
    account: initial?.account ?? accounts[0] ?? '',
    note: initial?.note ?? '',
  }));
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const fixedId = initial?.customerId ?? customerId;

  const save = () => {
    const e: Record<string, string> = {};
    const amount = parseFlexibleNumber(f.amount);
    if (!f.payerName.trim()) e.payerName = 'Firma adı zorunludur.';
    if (amount === null || amount <= 0) e.amount = 'Sıfırdan büyük bir tutar girin.';
    if (!f.date) e.date = 'Tarih zorunludur.';
    setErr(e);
    if (Object.keys(e).length) return;
    actions.saveReceipt({
      id: initial?.id, customerId: resolveCustomer(f.payerName, fixedId), payerName: f.payerName.trim(),
      amount: Math.round(amount! * 100) / 100, date: f.date, account: normalizeBankAccount(f.account, accounts) || undefined, note: f.note.trim() || undefined,
    });
    toast(initial ? 'Tahsilat güncellendi.' : 'Tahsilat kaydedildi.');
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={initial ? 'Tahsilatı düzenle' : 'Yeni tahsilat'} subtitle="Gelen ödeme cari bakiyeden düşülür."
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}><Save size={16} /> Kaydet</button></>}>
      <div className="form-grid">
        <Field label="Firma" required error={err.payerName} className="span-2">
          {fixedId && !initial
            ? <input className="input" value={f.payerName} onChange={(e) => set('payerName', e.target.value)} />
            : <CustomerNameInput id="rc-payers" value={f.payerName} onChange={(v) => set('payerName', v)} error={err.payerName} />}
        </Field>
        <Field label="Miktar (₺)" required error={err.amount}>
          <input className={cx('input num', err.amount && 'invalid')} inputMode="decimal" value={f.amount} onChange={(e) => set('amount', e.target.value)} placeholder="11.000,00" />
        </Field>
        <Field label="Ödeme tarihi" required error={err.date}><input type="date" className="input" value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
        <Field label="Ödenen hesap">
          <input className="input" list="rc-accounts" value={f.account} onChange={(e) => set('account', e.target.value)} />
          <datalist id="rc-accounts">{accounts.map((a) => <option key={a} value={a} />)}</datalist>
        </Field>
        <Field label="Açıklama"><input className="input" value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

// ---------------- Eşleşmemiş cariyi müşteriye bağla ----------------
export function LinkAccountModal({ account, onClose, onLinked }: { account: Account | null; onClose: () => void; onLinked?: (customerId: string) => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { user, can } = usePermissions();
  const customers = useDb((d) => d.customers);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState('');
  const key = account ? companyKey(account.name) : '';
  // Öneri: adı en çok benzeyen müşteriler üstte
  const list = useMemo(() => {
    const first = key.slice(0, 4);
    return customers
      .filter((c) => matches(q, c.companyName, ...(c.aliases ?? [])))
      .map((c) => ({ c, score: companyKey(c.companyName).startsWith(first) ? 1 : 0 }))
      .sort((a, b) => b.score - a.score || a.c.companyName.localeCompare(b.c.companyName, 'tr'))
      .slice(0, 50);
  }, [customers, q, key]);
  if (!account) return null;

  const link = (customerId: string) => {
    actions.linkAccount(customerId, account.invoices.map((i) => i.id), account.receipts.map((r) => r.id), account.names);
  };
  const confirmLink = () => {
    if (!sel) return;
    link(sel);
    toast('Cari müşteriye bağlandı. Bu adla gelen sonraki kayıtlar otomatik eşleşecek.');
    onClose();
    onLinked?.(sel);
  };
  const createCustomer = () => {
    const c = actions.saveCustomer({
      companyName: account.name, taxNumber: '', taxOffice: '', sector: '', contactName: '', email: '', phone: '', city: '',
      startDate: today(), status: 'active', ownerId: user?.id ?? 'u_admin', tags: [], certificates: [], subscriptions: [],
    });
    link(c.id);
    toast('Müşteri kaydı oluşturuldu; bilgilerini tamamlayın.');
    onClose();
    navigate(`/customers/${c.id}/edit`);
  };

  return (
    <Modal open onClose={onClose} title="Cariyi müşteriye bağla"
      subtitle={<>“{account.name}” · {account.invoices.length} fatura, {account.receipts.length} tahsilat · Bakiye {fmtMoney(account.balance, true)}</>}
      footer={<>
        {can('customers.create') && <button className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={createCustomer}><UserPlus size={16} /> Yeni müşteri olarak ekle</button>}
        <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
        <button className="btn btn-primary" disabled={!sel} onClick={confirmLink}><Link2 size={16} /> Bağla</button>
      </>}>
      <div className="stack" style={{ gap: 12 }}>
        {account.names.length > 1 && <div className="subtle">Dosyalardaki yazımlar: {account.names.join(' · ')}</div>}
        <input className="input" placeholder="Müşteri ara…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <div className="pick-list">
          {list.map(({ c }) => (
            <label key={c.id} className={cx('pick-list__item', sel === c.id && 'selected')}>
              <input type="radio" name="link-cust" checked={sel === c.id} onChange={() => setSel(c.id)} />
              <span><span className="strong">{c.companyName}</span>{c.city && <span className="subtle"> · {c.city}</span>}</span>
            </label>
          ))}
          {list.length === 0 && <div className="subtle" style={{ padding: 12 }}>Müşteri bulunamadı.</div>}
        </div>
      </div>
    </Modal>
  );
}
