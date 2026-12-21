// Teklif & Sözleşme modülü: belge listesi, şablondan hazırlama, önizleme,
// yazdırma/PDF, e-posta ile gönderme, şablon yönetimi ve tanıtım broşürleri.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Copy, Download, FilePlus2, FileSignature, FileText, Mail, Pencil, Plus, Printer, Save, Search, Trash2, X } from 'lucide-react';
import { actions, getDb, useDb, usePermissions } from '@/data/store';
import type { DocKind, DocLine, DocStatus, DocTemplate, EntityRef, SalesDocument } from '@/data/types';
import { CYCLE_LABELS, DOC_STATUS } from '@/lib/constants';
import { ALL_DOC_VARS, contextFor, DOC_EMAIL_CSS, documentPrintHtml, docTotals, fillTemplate, lineNet, partyNameFor, printDocument } from '@/lib/documents';
import { listHref, useQueryFilters } from '@/lib/hooks';
import { addDays, cx, fmtDate, fmtMoney, matches, today, uid } from '@/lib/utils';
import { Badge, EmptyState, Field, Modal, PageHeader, Pagination, Segmented, StatCard, useCardTable, useConfirm, usePagination, useToast } from '@/components/ui';
import { EntityLink, EntityPicker, dictationSupported, DictateButton } from '@/components/Extras';
import { FileGrid, UploadZone } from '@/components/FileManager';
import { VariablePicker } from './Messages';
import { ExcelMenu } from '@/components/ExcelMenu';

type Tab = 'proposal' | 'contract' | 'templates' | 'brochures';
const KIND_LABEL: Record<DocKind, string> = { proposal: 'Teklif', contract: 'Sözleşme' };
const STATUSES: Record<DocKind, DocStatus[]> = { proposal: ['draft', 'sent', 'accepted', 'rejected', 'expired'], contract: ['draft', 'sent', 'signed', 'cancelled', 'expired'] };

export default function Documents() {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const { values: f, set } = useQueryFilters(['tab', 'q', 'status'] as const);
  const tab = (f.tab || 'proposal') as Tab;
  const docs = useDb((d) => d.documents);
  const users = useDb((d) => d.users);
  const cardRef = useCardTable();

  const kind: DocKind = tab === 'contract' ? 'contract' : 'proposal';
  const rows = useMemo(() => docs.filter((d) => d.kind === kind && (!f.status || d.status === f.status) && matches(f.q, d.number, d.title, d.partyName))
    .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.number.localeCompare(a.number)), [docs, kind, f.status, f.q]);
  const pg = usePagination(rows, 15);
  const T = today();
  const proposals = docs.filter((d) => d.kind === 'proposal');
  const open = proposals.filter((d) => d.status === 'sent' && (!d.validUntil || d.validUntil >= T));
  const decided = proposals.filter((d) => d.status === 'accepted' || d.status === 'rejected');
  const rate = decided.length ? Math.round((proposals.filter((d) => d.status === 'accepted').length / decided.length) * 100) : 0;

  return (
    <>
      <PageHeader title="Teklif & Sözleşme" description="Hazır şablonlardan teklif ve sözleşme hazırlayın, gönderilen eski belgeleri ve tanıtım broşürlerini buradan bulun."
        actions={<><ExcelMenu sheet="documents" />{can('documents.manage') && <>
          <Link to="/documents/new?kind=contract" className="btn btn-secondary"><FileSignature size={16} /> Yeni sözleşme</Link>
          <Link to="/documents/new?kind=proposal" className="btn btn-primary"><FilePlus2 size={16} /> Yeni teklif</Link>
        </>}</>} />
      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <StatCard label="Bekleyen teklifler" value={open.length} icon={<FileText size={18} />} tone="info" meta={fmtMoney(open.reduce((a, d) => a + docTotals(d).total, 0))} />
        <StatCard label="Kabul oranı" value={`%${rate}`} icon={<FileText size={18} />} tone="success" meta={`${decided.length} sonuçlanan teklif`} />
        <StatCard label="Toplam teklif" value={proposals.length} icon={<FileText size={18} />} tone="primary" />
        <StatCard label="Sözleşmeler" value={docs.filter((d) => d.kind === 'contract').length} icon={<FileSignature size={18} />} tone="purple" meta={`${docs.filter((d) => d.kind === 'contract' && d.status === 'signed').length} imzalı`} />
      </div>
      <div className="tabs">
        {([['proposal', 'Teklifler', proposals.length], ['contract', 'Sözleşmeler', docs.length - proposals.length], ['templates', 'Şablonlar'], ['brochures', 'Broşürler']] as const).map(([k, l, n]) => (
          <button key={k} className={cx('tab', tab === k && 'active')} onClick={() => { set('tab', k === 'proposal' ? '' : k); }}>{l}{n !== undefined && <span className="count">{n}</span>}</button>
        ))}
      </div>
      {(tab === 'proposal' || tab === 'contract') && (
        <div className="card">
          <div className="filters">
            <div className="filters__search"><Search size={15} /><input className="input" placeholder="No, başlık veya firma ara…" value={f.q} onChange={(e) => set('q', e.target.value)} /></div>
            <select className="select" value={f.status} onChange={(e) => set('status', e.target.value)}>
              <option value="">Tüm durumlar</option>{STATUSES[kind].map((s) => <option key={s} value={s}>{DOC_STATUS[s].label}</option>)}
            </select>
          </div>
          {rows.length === 0 ? <EmptyState icon={<FileText size={22} />} title={`${KIND_LABEL[kind]} bulunamadı`} text="Yeni belge hazırlamak için sağ üstteki butonu kullanın." /> : <>
            <div className="table-wrap">
              <table ref={cardRef} className="table table--cards">
                <thead><tr><th>Belge</th><th>Firma / kişi</th><th>Tarih</th><th>{kind === 'proposal' ? 'Geçerlilik' : 'Bitiş'}</th><th className="right">Tutar</th><th>Durum</th><th>Hazırlayan</th></tr></thead>
                <tbody>
                  {pg.slice.map((d) => {
                    const expired = d.validUntil && d.validUntil < T && d.status === 'sent';
                    return (
                      <tr key={d.id} className="clickable" onClick={() => navigate(`/documents/${d.id}`)}>
                        <td><div className="strong">{d.number}</div><div className="subtle">{d.title}</div></td>
                        <td>{d.related ? <EntityLink refValue={d.related} /> : d.partyName}</td>
                        <td className="nowrap">{fmtDate(d.issueDate)}</td>
                        <td className={cx('nowrap', expired && 'text-danger')}>{d.validUntil ? fmtDate(d.validUntil) : '—'}</td>
                        <td className="right num strong">{fmtMoney(docTotals(d).total)}</td>
                        <td><Badge tone={expired ? 'warning' : DOC_STATUS[d.status].tone}>{expired ? 'Süresi geçti' : DOC_STATUS[d.status].label}</Badge></td>
                        <td>{users.find((u) => u.id === d.ownerId)?.name ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination {...pg} />
          </>}
        </div>
      )}
      {tab === 'templates' && <TemplatesTab />}
      {tab === 'brochures' && <BrochuresTab />}
    </>
  );
}

// ---------------- Şablonlar ----------------
function TemplateModal({ open, onClose, tpl }: { open: boolean; onClose: () => void; tpl?: DocTemplate | null }) {
  const toast = useToast();
  const [f, setF] = useState({ kind: 'proposal' as DocKind, name: '', title: '', body: '' });
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (open) setF(tpl ? { kind: tpl.kind, name: tpl.name, title: tpl.title, body: tpl.body } : { kind: 'proposal', name: '', title: '{{firmaAdi}} – Teklif', body: 'Sayın {{yetkili|Yetkili}},\n\n…\n\n{{hizmetTablosu}}\n\nSaygılarımızla,\n{{temsilci}}' }); }, [open, tpl]);
  const insert = (token: string) => {
    const el = ref.current; const start = el?.selectionStart ?? f.body.length; const end = el?.selectionEnd ?? f.body.length;
    setF((x) => ({ ...x, body: x.body.slice(0, start) + token + x.body.slice(end) }));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length); });
  };
  const save = () => {
    if (!f.name.trim() || !f.body.trim()) { toast('Şablon adı ve metni girin.', 'error'); return; }
    actions.saveDocTemplate({ id: tpl?.id, ...f, name: f.name.trim() });
    toast('Şablon kaydedildi.'); onClose();
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title={tpl ? 'Şablonu Düzenle' : 'Yeni Şablon'} subtitle="Değişkenler belge hazırlanırken seçilen firmanın bilgileriyle otomatik doldurulur."
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Kaydet</button></>}>
      <div className="form-grid">
        <Field label="Tür"><Segmented value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={[{ value: 'proposal', label: 'Teklif' }, { value: 'contract', label: 'Sözleşme' }]} /></Field>
        <Field label="Şablon adı" required><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Örn. DİİB danışmanlık teklifi" /></Field>
        <Field label="Belge başlığı" className="span-2"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Metin" className="span-2" hint="{{hizmetTablosu}} yazdığınız yere fiyat tablosu gelir. **kalın**, “- ” ile madde yazabilirsiniz.">
          <textarea ref={ref} className="textarea" rows={14} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        </Field>
        <div className="span-2"><VariablePicker vars={ALL_DOC_VARS} onInsert={insert} /></div>
      </div>
    </Modal>
  );
}

function TemplatesTab() {
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const tpls = useDb((d) => d.docTemplates);
  const [modal, setModal] = useState<{ open: boolean; tpl?: DocTemplate | null }>({ open: false });
  const canEdit = can('documents.manage');
  return (
    <div className="card">
      <div className="card__head"><div><h3>Teklif & sözleşme şablonları</h3><div className="subtle">Örnek metinleri bir kez hazırlayın; her belgede firmaya göre otomatik dolsun.</div></div>
        {canEdit && <button className="btn btn-primary btn-sm" onClick={() => setModal({ open: true, tpl: null })}><Plus size={14} /> Yeni şablon</button>}</div>
      {tpls.length === 0 ? <EmptyState title="Şablon yok" /> : tpls.map((t) => (
        <div key={t.id} className="list-item">
          {t.kind === 'proposal' ? <FileText size={18} /> : <FileSignature size={18} />}
          <div className="list-item__main"><div className="list-item__title">{t.name} <Badge tone={t.kind === 'proposal' ? 'info' : 'purple'}>{KIND_LABEL[t.kind]}</Badge></div><div className="list-item__sub ellipsis">{t.body.slice(0, 140)}</div></div>
          {canEdit && <div className="row gap-sm">
            <Link className="btn btn-secondary btn-sm" to={`/documents/new?kind=${t.kind}&tpl=${t.id}`}>Kullan</Link>
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setModal({ open: true, tpl: t })} aria-label="Düzenle"><Pencil size={14} /></button>
            <button className="btn btn-ghost btn-icon btn-sm" aria-label="Sil" onClick={async () => { if (await confirm({ title: 'Şablon silinsin mi?', message: `“${t.name}” silinecek. Bu şablonla hazırlanmış belgeler etkilenmez.`, confirmText: 'Sil', danger: true })) { actions.deleteDocTemplate(t.id); toast('Şablon silindi.'); } }}><Trash2 size={14} /></button>
          </div>}
        </div>
      ))}
      <TemplateModal open={modal.open} tpl={modal.tpl} onClose={() => setModal({ open: false })} />
    </div>
  );
}

function BrochuresTab() {
  const { can, user } = usePermissions();
  const files = useDb((d) => d.files.filter((f) => !f.owner && f.folder === 'brochure'));
  const [q, setQ] = useState('');
  const list = files.filter((f) => matches(q, f.name, f.description));
  return (
    <div className="card">
      <div className="card__head"><div><h3>Tanıtım broşürleri</h3><div className="subtle">Müşteri istediğinde ekip buradan hızlıca açıp indirebilir veya paylaşabilir.</div></div>
        {files.length > 6 && <input className="input" style={{ maxWidth: 220 }} placeholder="Broşür ara…" value={q} onChange={(e) => setQ(e.target.value)} />}</div>
      {can('files.manage') && user && <div className="card__body" style={{ paddingBottom: 0 }}><UploadZone folder="brochure" accept=".pdf,image/*,.ppt,.pptx,.doc,.docx" /></div>}
      <div className="card__body"><FileGrid files={list} canManage={can('files.manage')} emptyText="Henüz broşür yüklenmedi. PDF veya görsel olarak ekleyebilirsiniz." /></div>
    </div>
  );
}

// ---------------- Belge görüntüleme ----------------
export function DocumentView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const d = useDb((db) => db.documents.find((x) => x.id === id));
  const company = useDb((db) => db.company);
  const owner = useDb((db) => db.users.find((u) => u.id === d?.ownerId));
  const [mail, setMail] = useState(false);
  if (!d) return <div className="card"><EmptyState title="Belge bulunamadı" action={<Link to="/documents" className="btn btn-secondary">Listeye dön</Link>} /></div>;
  const canEdit = can('documents.manage');
  const t = docTotals(d);
  const back = listHref('/documents');
  const duplicate = () => {
    const { id: _i, number: _n, createdAt: _c, updatedAt: _u, sentAt: _s, ...rest } = d;
    const copy = actions.saveDocument({ ...rest, status: 'draft', issueDate: today(), validUntil: d.validUntil ? addDays(today(), 30) : undefined, lines: d.lines.map((l) => ({ ...l, id: uid('dl_') })) });
    toast(`${copy.number} olarak kopyalandı.`); navigate(`/documents/${copy.id}/edit`);
  };
  return (
    <>
      <PageHeader back={{ to: back, label: 'Teklif & Sözleşme' }} crumbs={<><Link to={back}>Teklif & Sözleşme</Link> / <span>{d.number}</span></>}
        title={`${KIND_LABEL[d.kind]} ${d.number}`} description={<>{d.related ? <EntityLink refValue={d.related} showType /> : d.partyName} · {fmtDate(d.issueDate)} · {owner?.name}</>}
        actions={<>
          <button className="btn btn-secondary" onClick={() => !printDocument(d, company) && toast('Açılır pencere engellendi; tarayıcı izinlerini kontrol edin.', 'error')}><Printer size={16} /> Yazdır / PDF</button>
          {canEdit && <button className="btn btn-secondary" onClick={() => setMail(true)}><Mail size={16} /> E-posta</button>}
          {canEdit && <button className="btn btn-secondary" onClick={duplicate}><Copy size={16} /> Kopyala</button>}
          {canEdit && <Link to={`/documents/${d.id}/edit`} className="btn btn-primary"><Pencil size={16} /> Düzenle</Link>}
        </>} />
      <div className="grid grid-main">
        <div className="card doc-preview"><style>{DOC_EMAIL_CSS}</style><div className="doc-page-wrap" dangerouslySetInnerHTML={{ __html: documentPrintHtml(d, company) }} /></div>
        <div className="stack">
          <div className="card">
            <div className="card__head"><h3>Durum</h3><Badge tone={DOC_STATUS[d.status].tone}>{DOC_STATUS[d.status].label}</Badge></div>
            <div className="card__body stack" style={{ gap: 8 }}>
              {canEdit && <div className="status-buttons">
                {STATUSES[d.kind].map((s) => <button key={s} className={cx('btn btn-sm', d.status === s ? 'btn-primary' : 'btn-secondary')} onClick={() => { actions.setDocumentStatus(d.id, s); toast(`Durum: ${DOC_STATUS[s].label}`); }}>{DOC_STATUS[s].label}</button>)}
              </div>}
              <dl className="dl">
                <dt>Ara toplam</dt><dd className="num">{fmtMoney(t.subtotal, true)}</dd>
                <dt>KDV %{d.vatRate}</dt><dd className="num">{fmtMoney(t.vat, true)}</dd>
                <dt>Genel toplam</dt><dd className="num strong">{fmtMoney(t.total, true)}</dd>
                {d.sentAt && <><dt>Gönderildi</dt><dd>{fmtDate(d.sentAt)}</dd></>}
                <dt>Son güncelleme</dt><dd>{fmtDate(d.updatedAt)}</dd>
              </dl>
            </div>
          </div>
          {canEdit && <button className="btn btn-danger-ghost" onClick={async () => {
            if (await confirm({ title: 'Belge silinsin mi?', message: `${d.number} kalıcı olarak silinecek.`, confirmText: 'Sil', danger: true })) { actions.deleteDocument(d.id); toast('Belge silindi.'); navigate(back); }
          }}><Trash2 size={15} /> Belgeyi sil</button>}
        </div>
      </div>
      <SendDocModal doc={mail ? d : null} onClose={() => setMail(false)} />
    </>
  );
}


function SendDocModal({ doc, onClose }: { doc: SalesDocument | null; onClose: () => void }) {
  const toast = useToast();
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!doc) return;
    const ctx = contextFor(getDb(), doc.related);
    setTo(ctx.eposta ?? '');
    setMsg(`Sayın ${ctx.yetkili || 'Yetkili'},\n\n${doc.kind === 'proposal' ? 'Talebiniz doğrultusunda hazırladığımız teklifimizi' : 'Sözleşme taslağımızı'} aşağıda bilgilerinize sunarız.\n\nSaygılarımızla,\n${ctx.temsilci || ctx.sirketAdi || ''}`);
  }, [doc]);
  const send = async () => {
    if (!doc) return;
    if (!/^\S+@\S+\.\S+$/.test(to.trim())) { toast('Geçerli bir e-posta adresi girin.', 'error'); return; }
    setBusy(true);
    const r = await actions.sendDocumentEmail(doc.id, to.trim(), msg);
    setBusy(false);
    if (r.ok) { toast('Belge e-postayla gönderildi.'); onClose(); } else toast(`Gönderilemedi: ${r.error ?? ''}`, 'error');
  };
  return (
    <Modal open={!!doc} onClose={onClose} title="E-posta ile gönder" subtitle="Belge, e-postanın içinde biçimli olarak gönderilir. PDF eklemek isterseniz “Yazdır / PDF” ile kaydedip kendi e-postanızdan da iletebilirsiniz."
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" disabled={busy} onClick={() => void send()}><Mail size={15} /> {busy ? 'Gönderiliyor…' : 'Gönder'}</button></>}>
      <div className="form-grid">
        <Field label="Alıcı" className="span-2"><input className="input" type="email" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Mesaj" className="span-2"><textarea className="textarea" rows={7} value={msg} onChange={(e) => setMsg(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

// ---------------- Belge düzenleyici ----------------
function LinesEditor({ lines, onChange, currency }: { lines: DocLine[]; onChange: (l: DocLine[]) => void; currency: string }) {
  const packages = useDb((d) => d.packages.filter((p) => p.active));
  const upd = (id: string, patch: Partial<DocLine>) => onChange(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const addPkg = (pid: string, cycle: 'monthly' | 'yearly') => {
    const p = packages.find((x) => x.id === pid); if (!p) return;
    onChange([...lines, { id: uid('dl_'), packageId: p.id, description: `${p.name} (${CYCLE_LABELS[cycle]})`, quantity: 1, unitPrice: cycle === 'monthly' ? p.monthlyPrice : p.yearlyPrice, discount: 0 }]);
  };
  const [pick, setPick] = useState('');
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('yearly');
  return (
    <div className="lines-editor">
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Hizmet / açıklama</th><th className="right" style={{ width: 80 }}>Miktar</th><th className="right" style={{ width: 130 }}>Birim fiyat</th><th className="right" style={{ width: 90 }}>İndirim %</th><th className="right" style={{ width: 120 }}>Tutar</th><th style={{ width: 40 }} /></tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                <td><input className="input" value={l.description} onChange={(e) => upd(l.id, { description: e.target.value })} /></td>
                <td><input className="input right" type="number" min={0} step="any" value={l.quantity} onChange={(e) => upd(l.id, { quantity: Number(e.target.value) })} /></td>
                <td><input className="input right" type="number" min={0} step="any" value={l.unitPrice} onChange={(e) => upd(l.id, { unitPrice: Number(e.target.value) })} /></td>
                <td><input className="input right" type="number" min={0} max={100} step="any" value={l.discount} onChange={(e) => upd(l.id, { discount: Number(e.target.value) })} /></td>
                <td className="right num strong">{fmtMoney(lineNet(l), true)}</td>
                <td><button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => onChange(lines.filter((x) => x.id !== l.id))} aria-label="Satırı sil"><X size={14} /></button></td>
              </tr>
            ))}
            {lines.length === 0 && <tr><td colSpan={6} className="subtle" style={{ textAlign: 'center', padding: 16 }}>Henüz satır yok. Hizmet paketinden ekleyin veya serbest satır açın.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="row wrap gap-sm" style={{ marginTop: 10 }}>
        <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} style={{ minWidth: 220 }}>
          <option value="">Hizmet paketi seçin…</option>{packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <Segmented value={cycle} onChange={setCycle} options={[{ value: 'monthly', label: 'Aylık' }, { value: 'yearly', label: 'Yıllık' }]} />
        <button type="button" className="btn btn-secondary" disabled={!pick} onClick={() => { addPkg(pick, cycle); setPick(''); }}><Plus size={14} /> Paketi ekle</button>
        <button type="button" className="btn btn-ghost" onClick={() => onChange([...lines, { id: uid('dl_'), description: '', quantity: 1, unitPrice: 0, discount: 0 }])}><Plus size={14} /> Serbest satır</button>
        <span className="subtle">Para birimi: {currency}</span>
      </div>
    </div>
  );
}

type Draft = Omit<SalesDocument, 'id' | 'createdAt' | 'updatedAt' | 'number'> & { number?: string };

/** Firmanın aldığı / ilgilendiği hizmetlerden satır üretir. */
function linesFromEntity(related?: EntityRef): DocLine[] {
  const db = getDb();
  const pk = new Map(db.packages.map((p) => [p.id, p]));
  if (related?.type === 'lead') {
    const l = db.leads.find((x) => x.id === related.id);
    return (l?.interests ?? []).map((i) => { const p = pk.get(i.packageId); const price = p ? (i.billingCycle === 'monthly' ? p.monthlyPrice : p.yearlyPrice) : 0;
      return { id: uid('dl_'), packageId: i.packageId, description: `${p?.name ?? 'Hizmet'} (${CYCLE_LABELS[i.billingCycle]})`, quantity: 1, unitPrice: price, discount: i.discountType === 'percent' ? i.discountValue : price ? Math.round((i.discountValue / price) * 10000) / 100 : 0 }; });
  }
  if (related?.type === 'customer') {
    const c = db.customers.find((x) => x.id === related.id);
    return (c?.subscriptions ?? []).filter((s) => s.active).map((s) => { const p = pk.get(s.packageId);
      return { id: uid('dl_'), packageId: s.packageId, description: `${p?.name ?? 'Hizmet'} (${CYCLE_LABELS[s.billingCycle]})`, quantity: 1, unitPrice: s.listPrice, discount: s.discountType === 'percent' ? s.discountValue : s.listPrice ? Math.round((s.discountValue / s.listPrice) * 10000) / 100 : 0 }; });
  }
  return [];
}

export function DocumentEditor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = usePermissions();
  const existing = useDb((d) => d.documents.find((x) => x.id === id));
  const templates = useDb((d) => d.docTemplates);
  const company = useDb((d) => d.company);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const init = (): Draft => {
    if (existing) return { ...existing };
    const kind = (params.get('kind') as DocKind) || 'proposal';
    const rel = params.get('related')?.split(':');
    const related = rel && rel.length === 2 ? { type: rel[0] as EntityRef['type'], id: rel[1] } : undefined;
    const tpl = templates.find((t) => t.id === params.get('tpl')) ?? templates.find((t) => t.kind === kind);
    const base: Draft = {
      kind, title: '', related, partyName: partyNameFor(getDb(), related), templateId: tpl?.id, body: '', lines: linesFromEntity(related),
      vatRate: company.vatRate, currency: company.currency, issueDate: today(), validUntil: addDays(today(), kind === 'proposal' ? 30 : 365), status: 'draft', ownerId: user?.id ?? '',
    };
    if (tpl) { const ctx = contextFor(getDb(), related); base.title = fillTemplate(tpl.title, ctx, { ...base, number: '' }).text; base.body = fillTemplate(tpl.body, ctx, { ...base, number: '' }).text; }
    return base;
  };
  const [f, setF] = useState<Draft>(init);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF((x) => ({ ...x, [k]: v }));

  const applyTemplate = (tplId: string, related = f.related) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) { set('templateId', undefined); return; }
    const ctx = contextFor(getDb(), related);
    const r = fillTemplate(tpl.body, ctx, { ...f, number: f.number ?? existing?.number ?? '' });
    setF((x) => ({ ...x, templateId: tpl.id, title: fillTemplate(tpl.title, ctx, { ...x, number: '' }).text, body: r.text }));
    if (r.missing.length) toast(`Firmada boş alanlar var: ${r.missing.join(', ')}`, 'info');
  };
  const onRelated = (r?: EntityRef) => {
    setF((x) => ({ ...x, related: r, partyName: r ? partyNameFor(getDb(), r) : x.partyName, lines: x.lines.length ? x.lines : linesFromEntity(r) }));
    if (r && f.templateId) setTimeout(() => applyTemplate(f.templateId!, r), 0);
  };
  const insert = (token: string) => {
    const el = bodyRef.current; const start = el?.selectionStart ?? f.body.length; const end = el?.selectionEnd ?? f.body.length;
    const ctx = contextFor(getDb(), f.related);
    const value = token === '{{hizmetTablosu}}' ? token : fillTemplate(token, ctx, { ...f, number: existing?.number ?? '' }).text;
    setF((x) => ({ ...x, body: x.body.slice(0, start) + value + x.body.slice(end) }));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + value.length, start + value.length); });
  };
  const save = () => {
    if (!f.title.trim()) { toast('Belge başlığı girin.', 'error'); return; }
    if (!f.partyName.trim()) { toast('Firma veya kişi seçin ya da adını yazın.', 'error'); return; }
    const saved = actions.saveDocument({ ...f, id: existing?.id, title: f.title.trim(), partyName: f.partyName.trim(), lines: f.lines.filter((l) => l.description.trim() || l.unitPrice) });
    toast(existing ? 'Belge güncellendi.' : `${saved.number} oluşturuldu.`);
    navigate(`/documents/${saved.id}`, { replace: true });
  };
  const preview: SalesDocument = { ...f, id: 'preview', number: existing?.number ?? '(kayıtta verilecek)', createdAt: '', updatedAt: '' };
  const t = docTotals(f);
  const kindTemplates = templates.filter((x) => x.kind === f.kind);

  return (
    <>
      <PageHeader back={{ to: existing ? `/documents/${existing.id}` : listHref('/documents'), label: existing ? existing.number : 'Teklif & Sözleşme' }}
        crumbs={<><Link to={listHref('/documents')}>Teklif & Sözleşme</Link> / <span>{existing ? existing.number : `Yeni ${KIND_LABEL[f.kind].toLowerCase()}`}</span></>}
        title={existing ? `${existing.number} düzenle` : `Yeni ${KIND_LABEL[f.kind].toLowerCase()}`}
        actions={<><button className="btn btn-secondary" onClick={() => navigate(-1)}>Vazgeç</button><button className="btn btn-primary" onClick={save}><Save size={16} /> Kaydet</button></>} />
      <div className="doc-editor">
        <div className="stack">
          <div className="card"><div className="card__body">
            <div className="form-grid">
              {!existing && <Field label="Belge türü"><Segmented value={f.kind} onChange={(v) => { set('kind', v); set('validUntil', addDays(f.issueDate, v === 'proposal' ? 30 : 365)); }} options={[{ value: 'proposal', label: 'Teklif' }, { value: 'contract', label: 'Sözleşme' }]} /></Field>}
              <Field label="Şablon" hint="Seçince başlık ve metin firmaya göre doldurulur">
                <select className="select" value={f.templateId ?? ''} onChange={(e) => applyTemplate(e.target.value)}>
                  <option value="">— Şablonsuz —</option>{kindTemplates.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </Field>
              <Field label="Firma / kişi" className="span-2"><EntityPicker value={f.related} onChange={onRelated} types={['customer', 'lead', 'contact']} /></Field>
              {!f.related && <Field label="Sistemde olmayan firma adı" className="span-2"><input className="input" value={f.partyName} onChange={(e) => set('partyName', e.target.value)} /></Field>}
              <Field label="Başlık" required className="span-2"><input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
              <Field label="Belge tarihi"><input type="date" className="input" value={f.issueDate} onChange={(e) => set('issueDate', e.target.value)} /></Field>
              <Field label={f.kind === 'proposal' ? 'Geçerlilik tarihi' : 'Bitiş tarihi'}><input type="date" className="input" value={f.validUntil ?? ''} onChange={(e) => set('validUntil', e.target.value || undefined)} /></Field>
              <Field label="KDV oranı %"><input type="number" className="input" min={0} max={100} value={f.vatRate} onChange={(e) => set('vatRate', Number(e.target.value))} /></Field>
              <Field label="Para birimi"><select className="select" value={f.currency} onChange={(e) => set('currency', e.target.value as Draft['currency'])}><option>TRY</option><option>USD</option><option>EUR</option></select></Field>
            </div>
          </div></div>
          <div className="card">
            <div className="card__head"><div><h3>Hizmet / fiyat tablosu</h3><div className="subtle">Metinde {'{{hizmetTablosu}}'} yazan yere yerleşir.</div></div>
              {f.related && (f.related.type === 'customer' || f.related.type === 'lead') && <button className="btn btn-ghost btn-sm" onClick={() => set('lines', [...f.lines, ...linesFromEntity(f.related)])}><Download size={14} /> Firmanın hizmetlerini ekle</button>}</div>
            <div className="card__body"><LinesEditor lines={f.lines} onChange={(l) => set('lines', l)} currency={f.currency} />
              <div className="doc-totals"><span>Ara toplam <b>{fmtMoney(t.subtotal, true)}</b></span><span>KDV <b>{fmtMoney(t.vat, true)}</b></span><span className="strong">Genel toplam <b>{fmtMoney(t.total, true)}</b></span></div>
            </div>
          </div>
          <div className="card">
            <div className="card__head"><h3>Metin</h3>{dictationSupported() && <DictateButton onText={(x) => set('body', f.body ? `${f.body.replace(/\s+$/, '')} ${x}` : x)} />}</div>
            <div className="card__body stack">
              <textarea ref={bodyRef} className="textarea" rows={16} value={f.body} onChange={(e) => set('body', e.target.value)} />
              <VariablePicker vars={ALL_DOC_VARS} onInsert={insert} />
            </div>
          </div>
        </div>
        <div className="card doc-preview doc-preview--sticky">
          <div className="card__head"><h3>Önizleme</h3></div>
          <style>{DOC_EMAIL_CSS}</style>
          <div className="doc-page-wrap" dangerouslySetInnerHTML={{ __html: documentPrintHtml(preview, company) }} />
        </div>
      </div>
    </>
  );
}

