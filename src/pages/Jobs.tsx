// İş takibi (ERP): DİİB, yatırım teşvik vb. takipli işler; sorumlu ve adım bazlı görevlendirme.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Briefcase, CheckCircle2, Circle, Columns3, List, MessageSquare, Pencil, Plus, Save, Search, Send, Settings2, Trash2, Upload, X } from 'lucide-react';
import { actions, getDb, useDb, usePermissions } from '@/data/store';
import type { EntityRef, Job, JobStatus, JobStep, TaskPriority } from '@/data/types';
import { JOB_STATUS, PRIORITY, fieldBinding, isDiibType } from '@/lib/constants';
import { buildJobSheet, extraFieldKeys, firmName, foldKey, getJobField, templateOf } from '@/lib/jobSheets';
import { downloadWorkbook, jobPlan } from '@/lib/sheets';
import { ExcelMenu, ImportModal, committer, sheetByKey } from '@/components/ExcelMenu';
import { listHref, useQueryFilters } from '@/lib/hooks';
import { cx, fmtDate, matches, relativeDays, timeAgo, today, uid } from '@/lib/utils';
import { Avatar, Badge, ChipSelect, EmptyState, Field, FilterToggle, Modal, PageHeader, Segmented, StatCard, useCardTable, useConfirm, useToast } from '@/components/ui';
import { DictateTextarea, EntityLink, EntityPicker } from '@/components/Extras';
import FileManager from '@/components/FileManager';
import { RelatedEvents } from '@/components/RelatedPanels';

const STATUS_MAP = Object.fromEntries(JOB_STATUS.map((s) => [s.key, s])) as Record<JobStatus, (typeof JOB_STATUS)[number]>;

/** Uzun metin alanları (Excel'deki not / soru sütunları) çok satırlı gösterilir */
const isLongField = (k: string) => /notlar|yapilacak|sorular|ozel sart|dikkat|son durum|detay/.test(foldKey(k));

const progress = (j: Job) => (j.steps.length ? Math.round((j.steps.filter((s) => s.done).length / j.steps.length) * 100) : j.status === 'done' ? 100 : 0);
const FILTERS = ['q', 'type', 'status', 'who', 'view'] as const;

export default function Jobs() {
  const { user, can } = usePermissions();
  const navigate = useNavigate();
  const jobs = useDb((d) => d.jobs);
  const users = useDb((d) => d.users);
  const types = useDb((d) => d.lists.jobTypes);
  const lists = useDb((d) => d.lists);
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const { values: f, set } = useQueryFilters(FILTERS);
  const [importType, setImportType] = useState<string | null>(null);
  const toast = useToast();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [typesModal, setTypesModal] = useState(false);
  const cardRef = useCardTable();
  const view = f.view === 'board' ? 'board' : 'list';
  const T = today();
  const isMine = (j: Job, uid2: string) => j.ownerId === uid2 || j.memberIds.includes(uid2) || j.steps.some((s) => s.assigneeId === uid2 && !s.done);

  const filtered = useMemo(() => jobs.filter((j) =>
    matches(f.q, j.code, j.title, j.type, j.description, ...Object.values(j.fields)) &&
    (!f.type || j.type === f.type) &&
    (f.status === 'all' ? true : f.status ? j.status === f.status : !['done', 'cancelled'].includes(j.status) || view === 'board') &&
    (!f.who || (f.who === 'me' ? isMine(j, user?.id ?? '') : isMine(j, f.who))),
  ).sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')), [jobs, f.q, f.type, f.status, f.who, view, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = jobs.filter((j) => !['done', 'cancelled'].includes(j.status));
  const late = open.filter((j) => j.dueDate && j.dueDate < T);
  const mine = open.filter((j) => user && isMine(j, user.id));
  const myOpenSteps = jobs.flatMap((j) => j.steps.filter((s) => !s.done && s.assigneeId === user?.id)).length;
  const uname = (id?: string) => users.find((u) => u.id === id)?.name ?? '—';
  const filterCount = [f.type, f.status, f.who].filter(Boolean).length;

  const exportJobs = async (list: Job[], typesSel: string[] | undefined, name: string) => {
    try { await downloadWorkbook(`${name}-${T}.xlsx`, [{ title: name.slice(0, 31), data: buildJobSheet(getDb(), list, typesSel) }]); }
    catch { toast('Excel dosyası oluşturulamadı.', 'error'); }
  };
  const diibTypes = types.filter(isDiibType);
  const otherTypes = types.filter((t) => !isDiibType(t));
  const excelExtra = [
    { label: 'DİİB takip listesi (Excel)', onClick: () => void exportJobs(jobs.filter((j) => isDiibType(j.type)), diibTypes.slice(0, 1), 'DİİB TAKİP LİSTESİ') },
    { label: 'Diğer işler listesi (Excel)', onClick: () => void exportJobs(jobs.filter((j) => !isDiibType(j.type)), otherTypes, 'Diğer işleri') },
    ...(f.type ? [{ label: `Yalnızca “${f.type}” (filtreli)`, onClick: () => void exportJobs(filtered, [f.type], f.type) }] : []),
    ...(can('jobs.manage') ? [
      { label: 'DİİB listesini içe aktar', icon: <Upload size={15} />, onClick: () => setImportType(diibTypes[0] ?? 'DİİB') },
      { label: 'Diğer işler listesini içe aktar', icon: <Upload size={15} />, onClick: () => setImportType('Diğer') },
    ] : []),
  ];
  const typeTpl = f.type ? templateOf(lists, f.type) : null;
  const typeCols = typeTpl ? [...new Set([...typeTpl.fields, ...filtered.flatMap((j) => extraFieldKeys(j, typeTpl))].map((k) => k))].filter((k, i, a) => a.findIndex((x) => foldKey(x) === foldKey(k)) === i && foldKey(k) !== foldKey('FİRMA')) : [];

  const card = (j: Job) => {
    const p = progress(j);
    return (
      <div key={j.id} className="job-card" onClick={() => navigate(`/jobs/${j.id}`)}>
        <div className="row-between"><span className="subtle num">{j.code}</span><Badge tone={PRIORITY[j.priority].tone}>{PRIORITY[j.priority].label}</Badge></div>
        <div className="strong" style={{ margin: '4px 0' }}>{j.title}</div>
        <div className="subtle ellipsis">{j.type}{j.related ? ' · ' : ''}{j.related && <EntityLink refValue={j.related} />}</div>
        <div className="progress" style={{ margin: '8px 0 6px' }}><span style={{ width: `${p}%` }} /></div>
        <div className="row-between">
          <span className={cx('subtle', j.dueDate && j.dueDate < T && !['done', 'cancelled'].includes(j.status) && 'text-danger')}>{j.dueDate ? `Teslim ${fmtDate(j.dueDate)}` : 'Teslim tarihi yok'}</span>
          <div className="avatar-stack">{[j.ownerId, ...j.memberIds].slice(0, 4).map((id) => <Avatar key={id} name={uname(id)} size="sm" />)}</div>
        </div>
      </div>
    );
  };

  return (
    <>
      <PageHeader title="İş Takibi" description="DİİB, yatırım teşvik ve diğer takipli işler. Yeni iş açın, sorumlu ve ekip atayın; her adımın kimde olduğunu buradan izleyin."
        actions={<>
          <ExcelMenu sheet="jobs" extra={excelExtra} />
          {can('jobs.manage') && <button className="btn btn-secondary" onClick={() => setTypesModal(true)}><Settings2 size={16} /> İş türleri</button>}
          {can('jobs.manage') && <Link to="/jobs/new" className="btn btn-primary"><Plus size={16} /> Yeni iş</Link>}
        </>} />
      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <StatCard label="Açık işler" value={open.length} icon={<Briefcase size={18} />} tone="primary" />
        <StatCard label="Bana atanan" value={mine.length} icon={<Briefcase size={18} />} tone="info" meta={<button className="link-btn" onClick={() => set('who', 'me')}>{myOpenSteps} açık adım →</button>} />
        <StatCard label="Gecikmiş" value={late.length} icon={<Briefcase size={18} />} tone="danger" />
        <StatCard label="Tamamlanan" value={jobs.filter((j) => j.status === 'done').length} icon={<CheckCircle2 size={18} />} tone="success" />
      </div>
      <div className="card">
        <div className={cx('filters filters--collapsible', filtersOpen && 'open')}>
          <FilterToggle open={filtersOpen} onToggle={() => setFiltersOpen((v) => !v)} count={filterCount} />
          <div className="filters__search"><Search size={15} /><input className="input" placeholder="İş, no, belge no ara…" value={f.q} onChange={(e) => set('q', e.target.value)} /></div>
          <select className="select" value={f.who} onChange={(e) => set('who', e.target.value)}>
            <option value="">Tüm ekip</option><option value="me">Bana atananlar</option>
            {users.filter((u) => u.active && u.id !== user?.id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <select className="select" value={f.type} onChange={(e) => set('type', e.target.value)}>
            <option value="">Tüm iş türleri</option>{types.map((t) => <option key={t}>{t}</option>)}
          </select>
          {view === 'list' && <select className="select" value={f.status} onChange={(e) => set('status', e.target.value)}>
            <option value="">Açık işler</option><option value="all">Tümü</option>{JOB_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>}
          <Segmented value={view} onChange={(v) => set('view', v === 'board' ? 'board' : '')} options={[{ value: 'list', label: <><List size={14} /> Liste</> }, { value: 'board', label: <><Columns3 size={14} /> Pano</> }]} />
        </div>
        {view === 'board' ? (
          <div className="kanban job-board">
            {JOB_STATUS.map((s) => {
              const col = filtered.filter((j) => j.status === s.key);
              return (
                <div key={s.key} className="kanban__col"
                  onDragOver={(e) => can('jobs.manage') && e.preventDefault()}
                  onDrop={(e) => { const id = e.dataTransfer.getData('text/job'); const j = jobs.find((x) => x.id === id); if (j && j.status !== s.key) actions.saveJob({ ...j, status: s.key }); }}>
                  <div className="kanban__head"><Badge tone={s.tone} dot>{s.label}</Badge><span className="subtle">{col.length}</span></div>
                  <div className="kanban__list">
                    {col.map((j) => <div key={j.id} draggable={can('jobs.manage')} onDragStart={(e) => e.dataTransfer.setData('text/job', j.id)}>{card(j)}</div>)}
                    {col.length === 0 && <div className="subtle" style={{ padding: 12, textAlign: 'center' }}>—</div>}
                  </div>
                </div>
              );
            })}
          </div>
        ) : filtered.length === 0 ? <EmptyState icon={<Briefcase size={24} />} title="İş bulunamadı" text={can('jobs.manage') ? 'Yeni iş açarak başlayın.' : undefined} /> : typeTpl ? (
          // Tür seçiliyse Excel listesiyle aynı sütunlar (DİİB takip listesi / diğer işler)
          <div className="table-wrap sheet-wrap">
            <table className="table sheet-table">
              <thead><tr><th>FİRMA</th>{typeCols.map((k) => <th key={k}>{k}</th>)}<th>İş durumu</th><th>Sorumlu</th></tr></thead>
              <tbody>
                {filtered.map((j) => (
                  <tr key={j.id} className="clickable" onClick={() => navigate(`/jobs/${j.id}`)}>
                    <td><div className="strong">{firmName({ customers, leads }, j) || '—'}</div><div className="subtle">{j.code}</div></td>
                    {typeCols.map((k) => { const v = getJobField(j, k); const b = fieldBinding(k); return <td key={k} className={b && b !== 'description' ? 'nowrap' : undefined}>{b === 'startDate' || b === 'dueDate' ? (v ? fmtDate(v) : '') : <div className="clamp" title={v}>{v}</div>}</td>; })}
                    <td><Badge tone={STATUS_MAP[j.status].tone}>{STATUS_MAP[j.status].label}</Badge></td>
                    <td className="nowrap">{uname(j.ownerId)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-wrap">
            <table ref={cardRef} className="table table--cards">
              <thead><tr><th>İş</th><th>Firma</th><th>Durum</th><th>İlerleme</th><th>Teslim</th><th>Sorumlu / ekip</th></tr></thead>
              <tbody>
                {filtered.map((j) => {
                  const p = progress(j);
                  const isLate = j.dueDate && j.dueDate < T && !['done', 'cancelled'].includes(j.status);
                  return (
                    <tr key={j.id} className="clickable" onClick={() => navigate(`/jobs/${j.id}`)}>
                      <td><div className="strong">{j.title}</div><div className="subtle">{j.code} · {j.type}</div></td>
                      <td>{j.related ? <EntityLink refValue={j.related} /> : <span className="subtle">—</span>}</td>
                      <td><Badge tone={STATUS_MAP[j.status].tone}>{STATUS_MAP[j.status].label}</Badge> <Badge tone={PRIORITY[j.priority].tone}>{PRIORITY[j.priority].label}</Badge></td>
                      <td style={{ minWidth: 120 }}><div className="progress"><span style={{ width: `${p}%` }} /></div><div className="subtle">{j.steps.filter((s) => s.done).length}/{j.steps.length} adım · %{p}</div></td>
                      <td className={cx('nowrap', isLate && 'text-danger')}>{j.dueDate ? <>{fmtDate(j.dueDate)}<div className="subtle">{relativeDays(j.dueDate)}</div></> : '—'}</td>
                      <td><div className="avatar-stack">{[j.ownerId, ...j.memberIds].slice(0, 4).map((id) => <Avatar key={id} name={uname(id)} size="sm" />)}</div><div className="subtle">{uname(j.ownerId)}</div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <JobTypesModal open={typesModal} onClose={() => setTypesModal(false)} />
      <ImportModal open={!!importType} onClose={() => setImportType(null)} defs={[sheetByKey('jobs')]} title={importType && isDiibType(importType) ? 'DİİB takip listesini içe aktar' : 'Diğer işler listesini içe aktar'}
        planOverride={(rows) => jobPlan({ db: getDb(), me: user?.id ?? '' }, rows, committer, importType ?? 'Diğer')} />
    </>
  );
}

function JobTypesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const lists = useDb((d) => d.lists);
  const [text, setText] = useState('');
  const [sel, setSel] = useState('');
  const [tpls, setTpls] = useState<Record<string, { fields: string; steps: string }>>({});
  useEffect(() => {
    if (!open) return;
    setText(lists.jobTypes.join('\n'));
    setSel(lists.jobTypes[0] ?? '');
    setTpls(Object.fromEntries(lists.jobTypes.map((t) => { const tp = templateOf(lists, t); return [t, { fields: tp.fields.join('\n'), steps: tp.steps.join('\n') }]; })));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const typeList = [...new Set(text.split('\n').map((x) => x.trim()).filter(Boolean))];
  const cur = tpls[sel] ?? (() => { const tp = templateOf(lists, sel); return { fields: tp.fields.join('\n'), steps: tp.steps.join('\n') }; })();
  const upd = (k: 'fields' | 'steps', v: string) => setTpls((x) => ({ ...x, [sel]: { ...cur, [k]: v } }));
  const lines = (v: string) => [...new Set(v.split('\n').map((x) => x.trim()).filter(Boolean))];
  const save = () => {
    const jobTemplates = { ...lists.jobTemplates };
    for (const t of typeList) { const e = tpls[t]; if (e) jobTemplates[t] = { fields: lines(e.fields), steps: lines(e.steps) }; }
    actions.saveLists({ ...lists, jobTypes: typeList, jobTemplates });
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title="İş türleri ve şablonları" subtitle="Her türün Excel listesindeki sütunları (işe özel alanlar) ve önerilen adımları buradan düzenlenir."
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Kaydet</button></>}>
      <div className="form-grid-3">
        <Field label="İş türleri (her satıra bir tür)"><textarea className="textarea" rows={16} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="span-2 stack" style={{ gap: 10 }}>
          <Field label="Şablonunu düzenle"><select className="select" value={sel} onChange={(e) => setSel(e.target.value)}>{typeList.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Sütunlar / ek alanlar (her satıra bir alan)" hint="“Belge Tarihi / Başlama Tarihi” başlangıca, “Süre Sonu / Bitirilmesi gereken tarih” teslim tarihine, “NOTLARIM” açıklamaya bağlanır.">
            <textarea className="textarea" rows={8} value={cur.fields} onChange={(e) => upd('fields', e.target.value)} />
          </Field>
          <Field label="Önerilen adımlar (her satıra bir adım)"><textarea className="textarea" rows={4} value={cur.steps} onChange={(e) => upd('steps', e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- İş formu ----------------
type Draft = Omit<Job, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'code' | 'comments'>;

export function JobForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = usePermissions();
  const existing = useDb((d) => d.jobs.find((j) => j.id === id));
  const users = useDb((d) => d.users.filter((u) => u.active));
  const types = useDb((d) => d.lists.jobTypes);
  const lists = useDb((d) => d.lists);
  const [f, setF] = useState<Draft>(() => {
    if (existing) { const { id: _i, createdAt: _c, updatedAt: _u, createdBy: _b, code: _k, comments: _m, ...rest } = existing; return rest; }
    const rel = params.get('related')?.split(':');
    const type = types[0] ?? 'Diğer';
    const preset = templateOf(lists, type);
    return {
      title: '', type, related: rel?.length === 2 ? { type: rel[0] as EntityRef['type'], id: rel[1] } : undefined, status: 'new', priority: 'medium',
      ownerId: user?.id ?? '', memberIds: [], startDate: today(), dueDate: '', fields: Object.fromEntries(preset.fields.filter((k) => !fieldBinding(k)).map((k) => [k, ''])),
      steps: preset.steps.map((t) => ({ id: uid('js_'), title: t, done: false })), description: '',
    };
  });
  const [newField, setNewField] = useState('');
  const tpl = templateOf(lists, f.type);
  const boundLabel = (b: 'startDate' | 'dueDate' | 'description', fallback: string) => tpl.fields.find((k) => fieldBinding(k) === b) ?? fallback;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF((x) => ({ ...x, [k]: v }));
  const changeType = (type: string) => {
    const preset = templateOf(lists, type);
    setF((x) => ({
      ...x, type,
      fields: { ...Object.fromEntries(preset.fields.filter((k) => !fieldBinding(k)).map((k) => [k, ''])), ...Object.fromEntries(Object.entries(x.fields).filter(([, v]) => v)) },
      steps: x.steps.length ? x.steps : preset.steps.map((t) => ({ id: uid('js_'), title: t, done: false })),
    }));
  };
  const updStep = (sid: string, patch: Partial<JobStep>) => set('steps', f.steps.map((s) => (s.id === sid ? { ...s, ...patch } : s)));
  const save = () => {
    if (!f.title.trim()) { toast('İş başlığı girin.', 'error'); return; }
    const saved = actions.saveJob({ ...f, id: existing?.id, title: f.title.trim(), dueDate: f.dueDate || undefined, startDate: f.startDate || undefined, comments: existing?.comments ?? [], steps: f.steps.filter((s) => s.title.trim()) });
    toast(existing ? 'İş güncellendi.' : `${saved.code} açıldı.`);
    navigate(`/jobs/${saved.id}`, { replace: true });
  };

  return (
    <>
      <PageHeader back={{ to: existing ? `/jobs/${existing.id}` : listHref('/jobs'), label: existing ? existing.code : 'İş Takibi' }} crumbs={<><Link to={listHref('/jobs')}>İş Takibi</Link> / <span>{existing ? existing.code : 'Yeni iş'}</span></>}
        title={existing ? 'İşi düzenle' : 'Yeni iş'} actions={<><button className="btn btn-secondary" onClick={() => navigate(-1)}>Vazgeç</button><button className="btn btn-primary" onClick={save}><Save size={16} /> Kaydet</button></>} />
      <div className="card">
        <div className="form-section">
          <div className="form-grid-3">
            <Field label="İş başlığı" required className="span-2"><input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} autoFocus placeholder="Örn. DİİB başvurusu" /></Field>
            <Field label="İş türü">
              <select className="select" value={f.type} onChange={(e) => changeType(e.target.value)}>{[...new Set([...types, f.type])].map((t) => <option key={t}>{t}</option>)}</select>
            </Field>
            <Field label="Firma" className="span-2"><EntityPicker value={f.related} onChange={(r) => set('related', r)} types={['customer', 'lead']} /></Field>
            <Field label="Öncelik"><select className="select" value={f.priority} onChange={(e) => set('priority', e.target.value as TaskPriority)}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
            <Field label="Durum"><select className="select" value={f.status} onChange={(e) => set('status', e.target.value as JobStatus)}>{JOB_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></Field>
            <Field label={boundLabel('startDate', 'Başlangıç')}><input type="date" className="input" value={f.startDate ?? ''} onChange={(e) => set('startDate', e.target.value)} /></Field>
            <Field label={boundLabel('dueDate', 'Teslim tarihi')}><input type="date" className="input" value={f.dueDate ?? ''} onChange={(e) => set('dueDate', e.target.value)} /></Field>
            <Field label="Sorumlu"><select className="select" value={f.ownerId} onChange={(e) => set('ownerId', e.target.value)}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
            <Field label="Ekip (görevlendirilenler)" className="span-2"><ChipSelect value={f.memberIds} onChange={(v) => set('memberIds', v.filter((x) => x !== f.ownerId))} options={users.filter((u) => u.id !== f.ownerId).map((u) => ({ value: u.id, label: u.name }))} /></Field>
          </div>
        </div>
        <div className="form-section">
          <div className="form-section__title">İşe özel bilgiler</div>
          <div className="form-section__desc">İş türünün Excel listesindeki sütunlar (İş türleri → şablon). İstediğiniz alanı ekleyebilirsiniz.</div>
          <div className="form-grid-3">
            {Object.entries(f.fields).map(([k, v]) => (
              <Field key={k} label={<span className="row-between" style={{ width: '100%' }}>{k}<button type="button" className="link-btn subtle" onClick={() => { const n = { ...f.fields }; delete n[k]; set('fields', n); }}>kaldır</button></span>}>
                {isLongField(k) ? <textarea className="textarea" rows={3} value={v} onChange={(e) => set('fields', { ...f.fields, [k]: e.target.value })} />
                  : <input className="input" value={v} onChange={(e) => set('fields', { ...f.fields, [k]: e.target.value })} />}
              </Field>
            ))}
            <Field label="Yeni alan">
              <div className="row gap-sm"><input className="input" value={newField} placeholder="Alan adı" onChange={(e) => setNewField(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && newField.trim()) { e.preventDefault(); set('fields', { ...f.fields, [newField.trim()]: '' }); setNewField(''); } }} />
                <button type="button" className="btn btn-secondary" onClick={() => { if (newField.trim()) { set('fields', { ...f.fields, [newField.trim()]: '' }); setNewField(''); } }}><Plus size={14} /></button></div>
            </Field>
          </div>
        </div>
        <div className="form-section">
          <div className="form-section__title">Adımlar ve görevlendirme</div>
          <div className="form-section__desc">Her adımı bir ekip üyesine atayın; kişiler kendi takvimlerinde ve “Bana atananlar”da görür.</div>
          <div className="step-editor">
            {f.steps.map((s, i) => (
              <div key={s.id} className="step-editor__row">
                <span className="step-editor__n">{i + 1}</span>
                <input className="input" value={s.title} onChange={(e) => updStep(s.id, { title: e.target.value })} placeholder="Adım" />
                <select className="select" value={s.assigneeId ?? ''} onChange={(e) => updStep(s.id, { assigneeId: e.target.value || undefined })}>
                  <option value="">Atanmadı</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
                <input type="date" className="input" value={s.dueDate ?? ''} onChange={(e) => updStep(s.id, { dueDate: e.target.value || undefined })} />
                <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => set('steps', f.steps.filter((x) => x.id !== s.id))} aria-label="Adımı sil"><X size={14} /></button>
              </div>
            ))}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => set('steps', [...f.steps, { id: uid('js_'), title: '', done: false }])}><Plus size={14} /> Adım ekle</button>
          </div>
        </div>
        <div className="form-section"><Field label={boundLabel('description', 'Açıklama / notlar')}><DictateTextarea value={f.description ?? ''} onChange={(v) => set('description', v)} rows={5} /></Field></div>
      </div>
    </>
  );
}

// ---------------- İş detayı ----------------
export function JobDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const j = useDb((d) => d.jobs.find((x) => x.id === id));
  const users = useDb((d) => d.users);
  const lists = useDb((d) => d.lists);
  const [comment, setComment] = useState('');
  const [tab, setTab] = useState<'steps' | 'calendar' | 'files'>('steps');
  if (!j) return <div className="card"><EmptyState title="İş bulunamadı" action={<Link to="/jobs" className="btn btn-secondary">Listeye dön</Link>} /></div>;
  const canEdit = can('jobs.manage');
  const isMember = !!user && (j.ownerId === user.id || j.memberIds.includes(user.id));
  const uname = (uid2?: string) => users.find((u) => u.id === uid2)?.name ?? '—';
  const p = progress(j);
  const T = today();
  const remove = async () => {
    if (await confirm({ title: 'İş silinsin mi?', message: `${j.code} · ${j.title} ve ekli dosyaları kalıcı olarak silinecek.`, confirmText: 'Sil', danger: true })) { actions.deleteJob(j.id); toast('İş silindi.'); navigate(listHref('/jobs')); }
  };
  const addComment = () => { if (!comment.trim()) return; actions.addJobComment(j.id, comment.trim()); setComment(''); };

  return (
    <>
      <PageHeader back={{ to: listHref('/jobs'), label: 'İş Takibi' }} crumbs={<><Link to={listHref('/jobs')}>İş Takibi</Link> / <span>{j.code}</span></>}
        title={j.title} description={<>{j.code} · {j.type}{j.related && <> · <EntityLink refValue={j.related} showType /></>}</>}
        actions={canEdit && <>
          <button className="btn btn-danger-ghost btn-icon" onClick={() => void remove()} aria-label="Sil" title="Sil"><Trash2 size={16} /></button>
          <Link to={`/jobs/${j.id}/edit`} className="btn btn-primary"><Pencil size={16} /> Düzenle</Link>
        </>} />
      <div className="grid grid-main">
        <div>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card__body">
              <div className="row-between wrap gap-sm">
                <div className="row gap-sm wrap">
                  {canEdit ? (
                    <select className="select" value={j.status} onChange={(e) => { actions.saveJob({ ...j, status: e.target.value as JobStatus }); toast('Durum güncellendi.'); }} style={{ width: 'auto' }}>
                      {JOB_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </select>
                  ) : <Badge tone={STATUS_MAP[j.status].tone}>{STATUS_MAP[j.status].label}</Badge>}
                  <Badge tone={PRIORITY[j.priority].tone}>{PRIORITY[j.priority].label} öncelik</Badge>
                  {j.dueDate && <Badge tone={j.dueDate < T && j.status !== 'done' ? 'danger' : 'neutral'}>Teslim {fmtDate(j.dueDate)} · {relativeDays(j.dueDate)}</Badge>}
                </div>
                <span className="strong">%{p}</span>
              </div>
              <div className="progress progress--lg" style={{ marginTop: 10 }}><span style={{ width: `${p}%` }} /></div>
            </div>
          </div>
          <div className="tabs">
            {([['steps', 'Adımlar', `${j.steps.filter((s) => s.done).length}/${j.steps.length}`], ['calendar', 'Takvim', undefined], ['files', 'Dosyalar', undefined]] as const).map(([k, l, n]) => (
              <button key={k} className={cx('tab', tab === k && 'active')} onClick={() => setTab(k)}>{l}{n !== undefined && <span className="count">{n}</span>}</button>
            ))}
          </div>
          {tab === 'steps' && (
            <div className="card">
              {j.steps.length === 0 ? <EmptyState title="Adım yok" text="Düzenle'den adım ekleyip ekip üyelerine atayabilirsiniz." /> : j.steps.map((s, i) => {
                const mineStep = s.assigneeId === user?.id;
                const can2 = canEdit || mineStep || isMember;
                return (
                  <div key={s.id} className={cx('list-item', s.done && 'task-done', mineStep && !s.done && 'is-mine')}>
                    <button className="btn btn-ghost btn-icon btn-sm" disabled={!can2} onClick={() => actions.toggleJobStep(j.id, s.id)} aria-label="Tamamla">
                      {s.done ? <CheckCircle2 size={19} color="var(--success)" /> : <Circle size={19} color="var(--text-3)" />}
                    </button>
                    <div className="list-item__main">
                      <div className="list-item__title">{i + 1}. {s.title}</div>
                      <div className="list-item__sub">{s.assigneeId ? uname(s.assigneeId) : 'Atanmadı'}{s.dueDate ? ` · ${fmtDate(s.dueDate)}` : ''}{s.done && s.doneAt ? ` · tamamlandı ${fmtDate(s.doneAt)}` : ''}{mineStep && !s.done ? ' · size atandı' : ''}</div>
                    </div>
                    {s.assigneeId && <Avatar name={uname(s.assigneeId)} size="sm" />}
                  </div>
                );
              })}
            </div>
          )}
          {tab === 'calendar' && <RelatedEvents related={{ type: 'job', id: j.id }} />}
          {tab === 'files' && <FileManager owner={{ type: 'job', id: j.id }} description="Başvuru dosyaları, resmi yazılar, müşteriden gelen belgeler." />}

          <div className="card" style={{ marginTop: 16 }}>
            <div className="card__head"><h3><MessageSquare size={16} style={{ verticalAlign: -3 }} /> Yorumlar</h3></div>
            {j.comments.length === 0 && <div className="subtle" style={{ padding: '0 20px 12px' }}>Henüz yorum yok.</div>}
            {j.comments.map((c) => (
              <div key={c.id} className="comment">
                <Avatar name={uname(c.userId)} size="sm" />
                <div style={{ flex: 1, minWidth: 0 }}><div><b>{uname(c.userId)}</b> <span className="subtle">{timeAgo(c.createdAt)}</span></div><div style={{ whiteSpace: 'pre-wrap' }}>{c.text}</div></div>
                {(c.userId === user?.id || canEdit) && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => actions.deleteJobComment(j.id, c.id)} aria-label="Yorumu sil"><X size={14} /></button>}
              </div>
            ))}
            {(canEdit || isMember) && <div className="card__body stack" style={{ gap: 8 }}>
              <DictateTextarea value={comment} onChange={setComment} rows={2} placeholder="Ekibe not yazın…" />
              <div><button className="btn btn-primary btn-sm" onClick={addComment} disabled={!comment.trim()}><Send size={14} /> Gönder</button></div>
            </div>}
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <div className="card__head"><h3>Bilgiler</h3></div>
            <div className="card__body"><dl className="dl">
              <dt>Sorumlu</dt><dd><div className="row gap-sm"><Avatar name={uname(j.ownerId)} size="sm" />{uname(j.ownerId)}</div></dd>
              <dt>Ekip</dt><dd>{j.memberIds.length ? j.memberIds.map(uname).join(', ') : '—'}</dd>
              <dt>{templateOf(lists, j.type).fields.find((k) => fieldBinding(k) === 'startDate') ?? 'Başlangıç'}</dt><dd>{fmtDate(j.startDate)}</dd>
              <dt>{templateOf(lists, j.type).fields.find((k) => fieldBinding(k) === 'dueDate') ?? 'Teslim'}</dt><dd>{fmtDate(j.dueDate)}</dd>
              {j.fields['FİRMA'] && <><dt>FİRMA</dt><dd>{j.fields['FİRMA']}</dd></>}
              {extraFieldKeys(j, templateOf(lists, j.type)).map((k) => <Fragment key={k}><dt>{k}</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{getJobField(j, k) || '—'}</dd></Fragment>)}
              <dt>Açan</dt><dd>{uname(j.createdBy)} · {fmtDate(j.createdAt)}</dd>
            </dl></div>
          </div>
          {j.description && <div className="card"><div className="card__head"><h3>{templateOf(lists, j.type).fields.find((k) => fieldBinding(k) === 'description') ?? 'Açıklama'}</h3></div><div className="card__body" style={{ whiteSpace: 'pre-wrap' }}>{j.description}</div></div>}
        </div>
      </div>
    </>
  );
}
