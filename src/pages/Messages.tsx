import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, BellRing, ChevronLeft, ChevronRight, Clock, Copy, FileText, History, Info, Mail, Pencil, Play, Plus, Save, Send, Trash2, Users,
} from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import type { EmailAutomation, EmailCampaign, EmailTemplate, MessageAudience } from '@/data/types';
import {
  AUTOMATION_META, AUTOMATION_VARS, MESSAGE_VARS, automationJobs, automationWindowHint, customerContext, makeHelpers, recipientsFor,
  renderTemplate, sampleContext, toEmailHtml, usedVars, validEmail, type MessageVar, type Recipient, type VarContext,
} from '@/lib/messaging';
import { MAIL_LIVE } from '@/lib/mailer';
import { CUSTOMER_STATUS } from '@/lib/constants';
import { cx, fmtDate, fmtDateTime, matches, timeAgo } from '@/lib/utils';
import { Badge, EmptyState, Field, Modal, PageHeader, Pagination, Segmented, Switch, useConfirm, usePagination, useToast } from '@/components/ui';
import { ExcelMenu } from '@/components/ExcelMenu';

type Tab = 'compose' | 'templates' | 'automations' | 'history';

export default function Messages() {
  const { can } = usePermissions();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'compose';
  const setTab = (t: Tab) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); n.delete('tpl'); return n; }, { replace: true });
  const tabs: { k: Tab; label: string; icon: ReactNode; show: boolean }[] = [
    { k: 'compose', label: 'Yeni Gönderim', icon: <Send size={15} />, show: can('messages.send') },
    { k: 'templates', label: 'Şablonlar', icon: <FileText size={15} />, show: can('messages.send') },
    { k: 'automations', label: 'Otomatik Bildirimler', icon: <BellRing size={15} />, show: can('settings.manage') },
    { k: 'history', label: 'Gönderim Geçmişi', icon: <History size={15} />, show: can('messages.send') },
  ];
  return (
    <>
      <PageHeader title="Toplu E-posta" description="Bilgilendirme e-postaları her alıcıya ayrı ayrı, kendi bilgileriyle doldurularak gönderilir."  actions={<ExcelMenu sheet="templates" />} />
      <ModeBanner />
      <div className="tabs">
        {tabs.filter((t) => t.show).map((t) => <button key={t.k} className={cx('tab', tab === t.k && 'active')} onClick={() => setTab(t.k)}>{t.icon}{t.label}</button>)}
      </div>
      {tab === 'compose' && <Compose onSent={() => setTab('history')} />}
      {tab === 'templates' && <Templates />}
      {tab === 'automations' && can('settings.manage') && <Automations />}
      {tab === 'history' && <HistoryTab />}
    </>
  );
}

function ModeBanner() {
  if (MAIL_LIVE) return null;
  return (
    <div className="callout tone-info" style={{ marginBottom: 16 }}>
      <Info size={16} />
      <div><strong>Demo modu:</strong> e-postalar gerçekten gönderilmez; her alıcı için hazırlanan e-posta <em>Ayarlar → E-posta Kayıtları</em>’na
        yazılır ve müşteri kartına aktivite olarak düşer. Gerçek gönderim için e-posta servisi (Resend + Cloudflare Worker) bağlanmalıdır.</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Değişken seçici: tıklanınca imlecin olduğu alana {{degisken}} ekler
// ---------------------------------------------------------------------------
export function VariablePicker({ vars, onInsert }: { vars: MessageVar[]; onInsert: (token: string) => void }) {
  const groups: { label: string; items: MessageVar[] }[] = [
    { label: 'Alıcı bilgileri', items: vars.filter((v) => v.scope === 'all' || v.scope === 'leads') },
    { label: 'Finans', items: vars.filter((v) => v.scope === 'customers') },
    { label: 'Bizim şirket', items: vars.filter((v) => v.scope === 'company') },
  ].filter((g) => g.items.length);
  return (
    <div className="var-picker">
      <div className="var-picker__hint">Değişken eklemek için tıklayın · Boş kalabilecek alanlar için varsayılan yazın: <code>{'{{yetkili|Yetkili}}'}</code></div>
      {groups.map((g) => (
        <div key={g.label} className="var-picker__group">
          <span className="var-picker__label">{g.label}</span>
          {g.items.map((v) => (
            <button key={v.key} type="button" className="var-chip" title={`${v.label} · örn. ${v.example}`} onClick={() => onInsert(`{{${v.key}}}`)}>
              {`{{${v.key}}}`}<span>{v.label}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Konu + metin düzenleyici; değişkenler son odaklanan alana eklenir. */
function MessageEditor({ subject, body, onSubject, onBody, vars }: {
  subject: string; body: string; onSubject: (v: string) => void; onBody: (v: string) => void; vars: MessageVar[];
}) {
  const subRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const last = useRef<'subject' | 'body'>('body');
  const insert = (token: string) => {
    const el = last.current === 'subject' ? subRef.current : bodyRef.current;
    const cur = last.current === 'subject' ? subject : body;
    const start = el?.selectionStart ?? cur.length; const end = el?.selectionEnd ?? cur.length;
    const next = cur.slice(0, start) + token + cur.slice(end);
    (last.current === 'subject' ? onSubject : onBody)(next);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length); });
  };
  return (
    <div className="stack">
      <Field label="Konu" required>
        <input ref={subRef} className="input" value={subject} onFocus={() => { last.current = 'subject'; }} onChange={(e) => onSubject(e.target.value)} placeholder="Örn. {{firmaAdi}} için bilgilendirme" />
      </Field>
      <Field label="Metin" required hint="Boş satır yeni paragraf başlatır. **kalın** yazmak için iki yıldız kullanın; bağlantı ve e-posta adresleri otomatik tıklanabilir olur.">
        <textarea ref={bodyRef} className="textarea msg-body" rows={12} value={body} onFocus={() => { last.current = 'body'; }} onChange={(e) => onBody(e.target.value)} placeholder={'Sayın {{yetkili|Yetkili}},\n\n…'} />
      </Field>
      <VariablePicker vars={vars} onInsert={insert} />
    </div>
  );
}

function EmailPreview({ subject, text, to }: { subject: string; text: string; to?: string }) {
  const company = useDb((d) => d.company);
  return (
    <div className="mail-preview">
      <div className="mail-preview__head">
        {to && <div><span className="subtle">Kime:</span> {to}</div>}
        <div><span className="subtle">Konu:</span> <strong>{subject || '—'}</strong></div>
      </div>
      <iframe className="email-frame" title="E-posta önizleme" srcDoc={toEmailHtml(text || ' ', company)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Yeni gönderim
// ---------------------------------------------------------------------------
interface HandOff { audience?: MessageAudience; ids?: string[] }

function Compose({ onSent }: { onSent: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const loc = useLocation();
  const [params] = useSearchParams();
  const handoff = (loc.state ?? {}) as HandOff;
  const db = useDb((d) => d);
  const [audience, setAudience] = useState<MessageAudience>(handoff.audience ?? (params.get('audience') as MessageAudience) ?? 'customers');
  const [selected, setSelected] = useState<Set<string>>(() => new Set(handoff.ids ?? []));
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [city, setCity] = useState('');
  const [pkg, setPkg] = useState('');
  const [onlyBalance, setOnlyBalance] = useState(false);
  const [templateId, setTemplateId] = useState(params.get('tpl') ?? '');
  const tpl0 = db.templates.find((t) => t.id === templateId);
  const [subject, setSubject] = useState(tpl0?.subject ?? '');
  const [body, setBody] = useState(tpl0?.body ?? '');
  const [pIdx, setPIdx] = useState(0);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);

  // Başka sayfadan gelen seçim bir kez uygulanır
  useEffect(() => { if (handoff.ids) navigate(loc.pathname + loc.search, { replace: true, state: null }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const helpers = useMemo(() => makeHelpers(db, audience === 'customers'), [db, audience]);
  const all = useMemo(() => recipientsFor(db, audience, helpers), [db, audience, helpers]);
  const entity = useMemo(() => new Map<string, { city: string; status: string; pkgs: string[] }>(
    audience === 'customers'
      ? db.customers.map((c) => [c.id, { city: c.city, status: c.status, pkgs: c.subscriptions.filter((s) => s.active).map((s) => s.packageId) }])
      : db.leads.map((l) => [l.id, { city: l.city, status: l.followStatus ?? '', pkgs: l.interests.map((i) => i.packageId) }]),
  ), [db, audience]);
  const statusOpts = audience === 'customers'
    ? Object.entries(CUSTOMER_STATUS).map(([v, m]) => ({ v, l: m.label }))
    : [...new Set(db.leads.map((l) => l.followStatus).filter(Boolean) as string[])].map((v) => ({ v, l: v }));
  const cities = useMemo(() => [...new Set([...entity.values()].map((e) => e.city).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr')), [entity]);

  const filtered = all.filter((r) => {
    const e = entity.get(r.id);
    return matches(q, r.name, r.contact, r.email) && (!status || e?.status === status) && (!city || e?.city === city)
      && (!pkg || e?.pkgs.includes(pkg)) && (!onlyBalance || (helpers.balances?.get(r.id) ?? 0) > 0.5);
  });
  const eligible = (r: Recipient) => validEmail(r.email) && !r.optOut;
  const chosen = all.filter((r) => selected.has(r.id) && eligible(r));
  const filteredEligible = filtered.filter(eligible);
  const allFilteredOn = filteredEligible.length > 0 && filteredEligible.every((r) => selected.has(r.id));
  const pg = usePagination(filtered, 12);

  const switchAudience = (a: MessageAudience) => { setAudience(a); setSelected(new Set()); setStatus(''); setPkg(''); setOnlyBalance(false); setPIdx(0); };
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSelected((s) => {
    const n = new Set(s);
    filteredEligible.forEach((r) => (allFilteredOn ? n.delete(r.id) : n.add(r.id)));
    return n;
  });
  const loadTemplate = (id: string) => {
    setTemplateId(id);
    const t = db.templates.find((x) => x.id === id);
    if (t) { setSubject(t.subject); setBody(t.body); }
  };

  // Doğrulama: bilinmeyen değişken gönderimi engeller, boş değerler uyarı verir
  const unknown = useMemo(() => renderTemplate(`${subject}\n${body}`, sampleContext(db.company)).unknown, [subject, body, db.company]);
  const missingStats = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of chosen) for (const k of renderTemplate(`${subject}\n${body}`, r.ctx).missing) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m.entries()];
  }, [chosen, subject, body]);
  const leadOnlyFinance = audience === 'leads' ? usedVars(subject, body).filter((k) => MESSAGE_VARS.find((v) => v.key === k)?.scope === 'customers') : [];

  const idx = Math.min(pIdx, Math.max(chosen.length - 1, 0));
  const cur = chosen[idx];
  const ctx: VarContext = cur?.ctx ?? sampleContext(db.company);
  const pSubject = renderTemplate(subject, ctx).text;
  const pText = renderTemplate(body, ctx).text;

  const canSend = chosen.length > 0 && subject.trim() && body.trim() && unknown.length === 0 && !progress;
  const send = async () => {
    const ok = await confirm({
      title: `${chosen.length} alıcıya gönderilsin mi?`,
      message: <>Her alıcıya kendi bilgileriyle doldurulmuş <strong>ayrı</strong> bir e-posta gönderilecek; alıcılar birbirini görmez.
        {missingStats.length > 0 && <><br /><br />Bazı alıcılarda boş kalan alanlar var: {missingStats.map(([k, n]) => `{{${k}}} (${n})`).join(', ')}.</>}
        {!MAIL_LIVE && <><br /><br />Demo modunda gönderim simüle edilir.</>}</>,
      confirmText: 'Gönder',
    });
    if (!ok) return;
    setProgress({ done: 0, total: chosen.length });
    const c = await actions.sendCampaign({ audience, ids: chosen.map((r) => r.id), subject, body }, (done, total) => setProgress({ done, total }));
    setProgress(null);
    toast(c.failedCount ? `${c.sentCount} e-posta gönderildi, ${c.failedCount} başarısız.` : `${c.sentCount} alıcıya ayrı ayrı ${MAIL_LIVE ? 'gönderildi' : 'gönderildi (simülasyon)'}.`, c.failedCount ? 'error' : 'success');
    setSelected(new Set());
    onSent();
  };

  const vars = MESSAGE_VARS.filter((v) => audience === 'customers' ? v.scope !== 'leads' : v.scope !== 'customers');

  return (
    <div className="msg-layout">
      <div className="card">
        <div className="card__head">
          <div><h3><Users size={16} /> 1. Alıcılar</h3><div className="subtle">{selected.size ? `${chosen.length} alıcı seçildi` : 'Listeden seçin veya filtreleyip tümünü seçin'}</div></div>
          <Segmented value={audience} onChange={switchAudience} options={[{ value: 'customers', label: 'Müşteriler' }, { value: 'leads', label: 'Potansiyel' }]} />
        </div>
        <div className="filters" style={{ padding: '0 16px 12px' }}>
          <input className="input" placeholder="Firma, yetkili, e-posta…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Durum">
            <option value="">Tüm durumlar</option>{statusOpts.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
          </select>
          <select className="select" value={city} onChange={(e) => setCity(e.target.value)} aria-label="İl">
            <option value="">Tüm iller</option>{cities.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select className="select" value={pkg} onChange={(e) => setPkg(e.target.value)} aria-label="Hizmet">
            <option value="">Tüm hizmetler</option>{db.packages.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {audience === 'customers' && <label className="check"><input type="checkbox" checked={onlyBalance} onChange={(e) => setOnlyBalance(e.target.checked)} /> Cari bakiyesi olanlar</label>}
        </div>
        <div className="table-wrap">
          <table className="table table--compact">
            <thead><tr>
              <th style={{ width: 36 }}><input type="checkbox" aria-label="Filtrelenenlerin tümünü seç" checked={allFilteredOn} onChange={toggleAll} disabled={!filteredEligible.length} /></th>
              <th>Firma</th><th>E-posta</th>
            </tr></thead>
            <tbody>
              {pg.slice.map((r) => {
                const ok = eligible(r);
                return (
                  <tr key={r.id} className={cx(ok && 'clickable', !ok && 'row-disabled')} onClick={() => ok && toggle(r.id)}>
                    <td><input type="checkbox" checked={ok && selected.has(r.id)} disabled={!ok} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} aria-label={r.name} /></td>
                    <td><div className="strong">{r.name}</div><div className="subtle">{r.contact || '—'}</div></td>
                    <td className="nowrap" style={{ fontSize: 12.5 }}>
                      {r.optOut ? <Badge tone="neutral">E-posta istemiyor</Badge> : validEmail(r.email) ? r.email : <Badge tone="warning">E-posta yok</Badge>}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && <tr><td colSpan={3} className="subtle" style={{ textAlign: 'center', padding: 24 }}>Kayıt bulunamadı.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pagination {...pg} />
        <div className="msg-selbar">
          <span><strong>{chosen.length}</strong> alıcı · filtrede {filteredEligible.length} gönderilebilir / {filtered.length} kayıt</span>
          {selected.size > 0 && <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>Seçimi temizle</button>}
        </div>
      </div>

      <div className="stack">
        <div className="card">
          <div className="card__head">
            <div><h3><Mail size={16} /> 2. İçerik</h3><div className="subtle">Değişkenler her alıcı için otomatik doldurulur.</div></div>
            <select className="select" style={{ maxWidth: 230 }} value={templateId} onChange={(e) => loadTemplate(e.target.value)} aria-label="Şablon">
              <option value="">Şablon seç…</option>{db.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div className="card__body">
            <MessageEditor subject={subject} body={body} onSubject={setSubject} onBody={setBody} vars={vars} />
            <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary btn-sm" disabled={!subject.trim() || !body.trim()} onClick={() => setSaveOpen(true)}><Save size={14} /> Şablon olarak kaydet</button>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card__head">
            <div><h3>3. Önizleme</h3><div className="subtle">{cur ? `${idx + 1} / ${chosen.length} · ${cur.name}` : 'Alıcı seçilmedi — örnek değerlerle gösteriliyor'}</div></div>
            {chosen.length > 1 && (
              <div className="row gap-sm">
                <button className="btn btn-secondary btn-icon btn-sm" aria-label="Önceki alıcı" onClick={() => setPIdx((idx - 1 + chosen.length) % chosen.length)}><ChevronLeft size={15} /></button>
                <button className="btn btn-secondary btn-icon btn-sm" aria-label="Sonraki alıcı" onClick={() => setPIdx((idx + 1) % chosen.length)}><ChevronRight size={15} /></button>
              </div>
            )}
          </div>
          <div className="card__body stack">
            {unknown.length > 0 && <div className="callout tone-danger"><AlertTriangle size={16} /><div>Tanınmayan değişken: {unknown.map((u) => <code key={u}>{`{{${u}}}`}</code>)}. Düzeltmeden gönderilemez.</div></div>}
            {leadOnlyFinance.length > 0 && <div className="callout tone-warning"><AlertTriangle size={16} /><div>Potansiyel müşterilerde finans bilgisi yoktur: {leadOnlyFinance.map((k) => `{{${k}}}`).join(', ')} boş kalır.</div></div>}
            {missingStats.length > 0 && (
              <div className="callout tone-warning"><AlertTriangle size={16} /><div>Bazı alıcılarda boş kalacak alanlar: {missingStats.map(([k, n]) => <span key={k} className="nowrap"><code>{`{{${k}}}`}</code> {n} alıcı </span>)}
                — varsayılan yazmak için <code>{'{{alan|varsayılan}}'}</code> kullanın.</div></div>
            )}
            <EmailPreview to={cur?.email} subject={pSubject} text={pText} />
          </div>
        </div>

        <div className="card msg-send">
          {progress ? (
            <div style={{ flex: 1 }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}><span>Gönderiliyor…</span><span className="num">{progress.done} / {progress.total}</span></div>
              <div className="progress"><span style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }} /></div>
            </div>
          ) : (
            <>
              <div className="subtle">{chosen.length ? <>{chosen.length} alıcıya <strong>ayrı ayrı</strong> gönderilecek</> : 'Gönderim için alıcı seçin'}</div>
              <button className="btn btn-primary" disabled={!canSend} onClick={send}><Send size={15} /> {chosen.length || ''} alıcıya gönder</button>
            </>
          )}
        </div>
      </div>

      <SaveTemplateModal open={saveOpen} onClose={() => setSaveOpen(false)} subject={subject} body={body}
        current={db.templates.find((t) => t.id === templateId)} onSaved={(t) => { setTemplateId(t.id); toast('Şablon kaydedildi.'); }} />
    </div>
  );
}

function SaveTemplateModal({ open, onClose, subject, body, current, onSaved }: {
  open: boolean; onClose: () => void; subject: string; body: string; current?: EmailTemplate; onSaved: (t: EmailTemplate) => void;
}) {
  const [name, setName] = useState('');
  useEffect(() => { if (open) setName(current ? current.name : ''); }, [open, current]);
  const save = (asNew: boolean) => {
    if (!name.trim()) return;
    onSaved(actions.saveTemplate({ id: asNew ? undefined : current?.id, name: name.trim(), subject, body }));
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} size="sm" title="Şablon olarak kaydet" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      {current && <button className="btn btn-secondary" disabled={!name.trim()} onClick={() => save(false)}>“{current.name}” güncelle</button>}
      <button className="btn btn-primary" disabled={!name.trim()} onClick={() => save(true)}>Yeni şablon</button>
    </>}>
      <Field label="Şablon adı" required><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save(!current)} /></Field>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Şablonlar
// ---------------------------------------------------------------------------
function Templates() {
  const templates = useDb((d) => d.templates);
  const company = useDb((d) => d.company);
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();
  const [edit, setEdit] = useState<Partial<EmailTemplate> | null>(null);
  const remove = async (t: EmailTemplate) => {
    if (await confirm({ title: 'Şablon silinsin mi?', message: `“${t.name}” şablonu silinecek.`, confirmText: 'Sil', danger: true })) { actions.deleteTemplate(t.id); toast('Şablon silindi.'); }
  };
  const save = () => {
    if (!edit?.name?.trim() || !edit.subject?.trim() || !edit.body?.trim()) return;
    actions.saveTemplate({ id: edit.id, name: edit.name.trim(), subject: edit.subject, body: edit.body });
    toast('Şablon kaydedildi.'); setEdit(null);
  };
  const sample = sampleContext(company);
  return (
    <>
      <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 14 }}>
        <button className="btn btn-primary" onClick={() => setEdit({ name: '', subject: '', body: '' })}><Plus size={15} /> Yeni Şablon</button>
      </div>
      {templates.length === 0 ? <div className="card"><EmptyState icon={<FileText size={22} />} title="Şablon yok" text="Sık gönderdiğiniz e-postaları şablon olarak kaydedin." /></div> : (
        <div className="tpl-grid">
          {templates.map((t) => (
            <div key={t.id} className="card tpl-card">
              <div className="tpl-card__name">{t.name}</div>
              <div className="tpl-card__subject">{t.subject}</div>
              <div className="tpl-card__body">{renderTemplate(t.body, sample).text}</div>
              <div className="tpl-card__vars">{usedVars(t.subject, t.body).slice(0, 6).map((v) => <span key={v} className="tag">{v}</span>)}</div>
              <div className="row gap-sm tpl-card__foot">
                <button className="btn btn-primary btn-sm" onClick={() => navigate(`/messages?tab=compose&tpl=${t.id}`)}><Send size={14} /> Bu şablonla gönder</button>
                <button className="btn btn-ghost btn-icon btn-sm" aria-label="Düzenle" onClick={() => setEdit(t)}><Pencil size={14} /></button>
                <button className="btn btn-ghost btn-icon btn-sm" aria-label="Kopyala" onClick={() => setEdit({ name: `${t.name} (kopya)`, subject: t.subject, body: t.body })}><Copy size={14} /></button>
                <button className="btn btn-ghost btn-icon btn-sm" aria-label="Sil" onClick={() => remove(t)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} size="lg" title={edit?.id ? 'Şablonu düzenle' : 'Yeni şablon'} footer={<>
        <button className="btn btn-secondary" onClick={() => setEdit(null)}>Vazgeç</button>
        <button className="btn btn-primary" disabled={!edit?.name?.trim() || !edit?.subject?.trim() || !edit?.body?.trim()} onClick={save}>Kaydet</button>
      </>}>
        {edit && (
          <div className="tpl-edit">
            <div className="stack">
              <Field label="Şablon adı" required><input className="input" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <MessageEditor subject={edit.subject ?? ''} body={edit.body ?? ''} vars={MESSAGE_VARS}
                onSubject={(v) => setEdit((x) => ({ ...x, subject: v }))} onBody={(v) => setEdit((x) => ({ ...x, body: v }))} />
            </div>
            <div><div className="subtle" style={{ marginBottom: 6 }}>Örnek değerlerle önizleme</div>
              <EmailPreview subject={renderTemplate(edit.subject ?? '', sample).text} text={renderTemplate(edit.body ?? '', sample).text} /></div>
          </div>
        )}
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Otomatik bildirimler
// ---------------------------------------------------------------------------
function Automations() {
  const automations = useDb((d) => d.automations);
  return (
    <div className="stack">
      <div className="callout tone-info"><Clock size={16} /><div>
        Etkin kurallar {MAIL_LIVE ? 'e-posta servisinde her saat başı' : 'panel her açıldığında'} kontrol edilir ve gereken e-postalar müşterilerin kayıtlı adreslerine
        <strong> ayrı ayrı</strong> gönderilir. Aynı ödeme, fatura veya ay için ikinci kez gönderilmez; pasif müşterilere ve e-postası olmayanlara gönderilmez.
      </div></div>
      {automations.map((a) => <AutomationCard key={a.id} a={a} />)}
    </div>
  );
}

function AutomationCard({ a }: { a: EmailAutomation }) {
  const toast = useToast();
  const confirm = useConfirm();
  const db = useDb((d) => d);
  const meta = AUTOMATION_META[a.id];
  const [draft, setDraft] = useState(a);
  const [open, setOpen] = useState(false);
  const [showJobs, setShowJobs] = useState(false);
  const [running, setRunning] = useState(false);
  useEffect(() => setDraft(a), [a]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(a);
  const jobs = useMemo(() => automationJobs(db, { ...draft, enabledAt: draft.enabled && !a.enabled ? new Date().toISOString() : draft.enabledAt }).filter((j) => validEmail(j.customer.email)), [db, draft, a.enabled]);
  const helpers = useMemo(() => makeHelpers(db), [db]);
  const vars = [...MESSAGE_VARS.filter((v) => v.scope !== 'leads'), ...AUTOMATION_VARS[a.id]];
  const sampleCtx = jobs[0] ? customerContext(jobs[0].customer, helpers, jobs[0].extra) : sampleContext(db.company, a.id);
  const unknown = renderTemplate(`${draft.subject}\n${draft.body}`, sampleContext(db.company, a.id)).unknown;

  const save = async () => {
    if (unknown.length) { toast(`Tanınmayan değişken: ${unknown.join(', ')}`, 'error'); return; }
    const turningOn = draft.enabled && !a.enabled;
    if (turningOn && jobs.length > 0 && !(await confirm({
      title: 'Kural etkinleştirilsin mi?',
      message: <>Şu an koşulu sağlayan <strong>{jobs.length}</strong> müşteriye ilk çalıştırmada e-posta gönderilecek.</>, confirmText: 'Etkinleştir',
    }))) return;
    actions.saveAutomation(draft);
    toast(draft.enabled ? 'Kural kaydedildi ve etkin.' : 'Kural kaydedildi.');
  };
  const runNow = async () => {
    if (!(await confirm({ title: 'Şimdi çalıştırılsın mı?', message: <>{jobs.length} e-posta gönderilecek.</>, confirmText: 'Gönder' }))) return;
    setRunning(true);
    const r = await actions.runAutomations(a.id);
    setRunning(false);
    toast(r.failed ? `${r.sent} gönderildi, ${r.failed} başarısız.` : `${r.sent} e-posta gönderildi${MAIL_LIVE ? '' : ' (simülasyon)'}.`, r.failed ? 'error' : 'success');
  };

  return (
    <div className={cx('card auto-card', a.enabled && 'auto-card--on')}>
      <div className="card__head">
        <div>
          <h3>{meta.title} {a.enabled ? <Badge tone="success" dot>Etkin</Badge> : <Badge tone="neutral">Kapalı</Badge>}</h3>
          <div className="subtle">{meta.description}</div>
        </div>
        <Switch checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} />
      </div>
      <div className="card__body stack">
        <div className="auto-row">
          {meta.daysLabel && (
            <Field label={meta.daysLabel}>
              <input className="input" type="number" min={meta.daysMin} max={meta.daysMax} style={{ maxWidth: 120 }} value={draft.days}
                onChange={(e) => setDraft({ ...draft, days: Math.min(meta.daysMax ?? 99, Math.max(meta.daysMin ?? 0, Number(e.target.value) || 0)) })} />
            </Field>
          )}
          <div className="auto-stat"><span className="subtle">Kapsam</span><span>{automationWindowHint(draft)}</span></div>
          <div className="auto-stat"><span className="subtle">Şu an gönderilecek</span>
            <button className="link-btn" onClick={() => setShowJobs((v) => !v)} disabled={!jobs.length}>{jobs.length} e-posta</button></div>
          <div className="auto-stat"><span className="subtle">Son çalışma</span><span>{a.lastRunAt ? timeAgo(a.lastRunAt) : '—'} · toplam {a.sent.length} gönderim</span></div>
        </div>
        {showJobs && jobs.length > 0 && (
          <div className="auto-jobs">{jobs.slice(0, 50).map((j) => <div key={j.key}><strong>{j.customer.companyName}</strong> <span className="subtle">· {j.customer.email} · {j.reason}</span></div>)}
            {jobs.length > 50 && <div className="subtle">… ve {jobs.length - 50} tane daha</div>}</div>
        )}
        {open ? (
          <div className="tpl-edit">
            <MessageEditor subject={draft.subject} body={draft.body} vars={vars}
              onSubject={(v) => setDraft((x) => ({ ...x, subject: v }))} onBody={(v) => setDraft((x) => ({ ...x, body: v }))} />
            <div><div className="subtle" style={{ marginBottom: 6 }}>{jobs[0] ? `Önizleme: ${jobs[0].customer.companyName}` : 'Örnek değerlerle önizleme'}</div>
              <EmailPreview to={jobs[0]?.customer.email} subject={renderTemplate(draft.subject, sampleCtx).text} text={renderTemplate(draft.body, sampleCtx).text} /></div>
          </div>
        ) : (
          <div className="auto-subject"><span className="subtle">Konu:</span> {draft.subject}</div>
        )}
        {unknown.length > 0 && <div className="callout tone-danger"><AlertTriangle size={16} /><div>Tanınmayan değişken: {unknown.join(', ')}</div></div>}
        <div className="row wrap gap-sm">
          <button className="btn btn-secondary btn-sm" onClick={() => setOpen((v) => !v)}><Pencil size={14} /> {open ? 'Metni gizle' : 'Metni düzenle'}</button>
          <span style={{ flex: 1 }} />
          {dirty && <button className="btn btn-ghost btn-sm" onClick={() => setDraft(a)}>Vazgeç</button>}
          <button className="btn btn-primary btn-sm" disabled={!dirty} onClick={save}><Save size={14} /> Kaydet</button>
          <button className="btn btn-secondary btn-sm" disabled={dirty || !jobs.length || running} onClick={runNow} title={dirty ? 'Önce kaydedin' : undefined}><Play size={14} /> Şimdi çalıştır</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Geçmiş
// ---------------------------------------------------------------------------
const CAMPAIGN_STATUS: Record<EmailCampaign['status'], { label: string; tone: 'success' | 'warning' | 'danger' | 'info' }> = {
  sent: { label: 'Gönderildi', tone: 'success' }, simulated: { label: 'Simüle edildi', tone: 'info' },
  partial: { label: 'Kısmen', tone: 'warning' }, failed: { label: 'Başarısız', tone: 'danger' },
};

function HistoryTab() {
  const campaigns = useDb((d) => d.campaigns);
  const autoCount = useDb((d) => d.emails.filter((e) => e.kind === 'automation').length);
  const users = useDb((d) => d.users);
  const pg = usePagination(campaigns, 12);
  const [view, setView] = useState<EmailCampaign | null>(null);
  const logs = useDb((d) => (view ? d.emails.filter((e) => e.campaignId === view.id) : []));
  const navigate = useNavigate();
  return (
    <div className="card">
      {campaigns.length === 0 ? <EmptyState icon={<History size={22} />} title="Henüz toplu gönderim yok" text="Yeni Gönderim sekmesinden ilk bilgilendirme e-postanızı gönderebilirsiniz." /> : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Konu</th><th>Kitle</th><th className="right">Alıcı</th><th className="right">Başarılı</th><th>Durum</th><th>Gönderen</th><th>Tarih</th></tr></thead>
              <tbody>{pg.slice.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => setView(c)}>
                  <td className="strong">{c.subject}</td>
                  <td>{c.audience === 'customers' ? 'Müşteriler' : 'Potansiyel'}</td>
                  <td className="right num">{c.recipientCount}</td>
                  <td className="right num">{c.sentCount}{c.failedCount > 0 && <span className="text-danger"> / {c.failedCount} hata</span>}</td>
                  <td><Badge tone={CAMPAIGN_STATUS[c.status].tone}>{CAMPAIGN_STATUS[c.status].label}</Badge></td>
                  <td className="nowrap">{users.find((u) => u.id === c.createdBy)?.name ?? '—'}</td>
                  <td className="nowrap muted">{fmtDateTime(c.createdAt)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Pagination {...pg} />
        </>
      )}
      {autoCount > 0 && <div className="subtle" style={{ padding: '10px 16px' }}>Otomatik bildirimlerle {autoCount} e-posta gönderildi — ayrıntılar Ayarlar → E-posta Kayıtları’nda.</div>}
      <Modal open={!!view} onClose={() => setView(null)} size="lg" title={view?.subject} subtitle={view && `${fmtDate(view.createdAt)} · ${view.recipientCount} alıcı`}
        footer={<button className="btn btn-secondary" onClick={() => { const v = view; setView(null); if (v) { navigate('/messages?tab=compose', { state: { audience: v.audience, ids: logs.map((l) => l.entityId).filter(Boolean) } }); } }}>
          <Send size={14} /> Aynı alıcılara yeni gönderim</button>}>
        {view && (
          <div className="table-wrap">
            <table className="table table--compact">
              <thead><tr><th>Alıcı</th><th>Konu (kişiye özel)</th><th>Durum</th></tr></thead>
              <tbody>{logs.map((l) => (
                <tr key={l.id}><td className="nowrap">{l.to.join(', ')}</td><td>{l.subject}</td>
                  <td><Badge tone={l.status === 'failed' ? 'danger' : l.status === 'sent' ? 'success' : 'info'}>{l.status === 'simulated' ? 'Simüle' : l.status === 'sent' ? 'Gönderildi' : 'Hata'}</Badge>
                    {l.error && <div className="subtle">{l.error}</div>}</td></tr>
              ))}
              {logs.length === 0 && <tr><td colSpan={3} className="subtle">Alıcı kayıtları eski olduğu için silinmiş.</td></tr>}</tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}

