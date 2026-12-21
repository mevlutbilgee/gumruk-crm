// Çalışma notları: ekibin mevzuat görüşmeleri, teşvik ve DİİB notları gibi
// iş yaparken başvurulan bilgi bankası.
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookOpen, Pencil, Pin, PinOff, Plus, Search, Settings2, Trash2, X } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import type { EntityRef, WorkNote } from '@/data/types';
import { cx, fmtDate, matches, timeAgo } from '@/lib/utils';
import { EmptyState, Field, Modal, PageHeader, useConfirm, useToast } from '@/components/ui';
import { DictateTextarea, EntityLink, EntityPicker } from '@/components/Extras';
import FileManager from '@/components/FileManager';
import { ExcelMenu } from '@/components/ExcelMenu';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Basit biçim: **kalın**, "- " liste, "1. " numaralı liste, bağlantılar */
export function richText(s: string): string {
  return s.trim().split(/\n{2,}/).map((block) => {
    const lines = block.split('\n');
    const fmt = (l: string) => esc(l).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/\b(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) return `<ul>${lines.map((l) => `<li>${fmt(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`;
    if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) return `<ol>${lines.map((l) => `<li>${fmt(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>`).join('')}</ol>`;
    return `<p>${lines.map(fmt).join('<br>')}</p>`;
  }).join('');
}

function NoteModal({ open, onClose, note }: { open: boolean; onClose: () => void; note?: WorkNote | null }) {
  const toast = useToast();
  const categories = useDb((d) => d.lists.noteCategories);
  const [f, setF] = useState({ title: '', category: '', body: '', tags: '', pinned: false, related: undefined as EntityRef | undefined });
  useEffect(() => {
    if (open) setF(note ? { title: note.title, category: note.category, body: note.body, tags: note.tags.join(', '), pinned: !!note.pinned, related: note.related } : { title: '', category: categories[0] ?? 'Genel', body: '', tags: '', pinned: false, related: undefined });
  }, [open, note]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (!f.title.trim()) { toast('Başlık girin.', 'error'); return; }
    actions.saveNote({ id: note?.id, title: f.title.trim(), category: f.category || 'Genel', body: f.body, tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean), pinned: f.pinned, related: f.related });
    toast(note ? 'Not güncellendi.' : 'Not kaydedildi.');
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title={note ? 'Notu Düzenle' : 'Yeni Çalışma Notu'}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Kaydet</button></>}>
      <div className="form-grid">
        <Field label="Başlık" required className="span-2"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus /></Field>
        <Field label="Kategori">
          <input className="input" list="note-cats" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
          <datalist id="note-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Etiketler" hint="Virgülle ayırın"><input className="input" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
        <Field label="İlgili kayıt (isteğe bağlı)" className="span-2"><EntityPicker value={f.related} onChange={(r) => setF({ ...f, related: r })} types={['customer', 'lead', 'job']} /></Field>
        <Field label="Not" className="span-2" hint="**kalın**, “- ” ile madde, “1. ” ile numaralı liste yazabilirsiniz.">
          <DictateTextarea value={f.body} onChange={(v) => setF({ ...f, body: v })} rows={12} />
        </Field>
        <label className="check span-2"><input type="checkbox" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} /> Üste sabitle</label>
      </div>
    </Modal>
  );
}

function CategoriesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const lists = useDb((d) => d.lists);
  const [text, setText] = useState('');
  useEffect(() => { if (open) setText(lists.noteCategories.join('\n')); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title="Not kategorileri" footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      <button className="btn btn-primary" onClick={() => { actions.saveLists({ ...lists, noteCategories: [...new Set(text.split('\n').map((x) => x.trim()).filter(Boolean))] }); onClose(); }}>Kaydet</button></>}>
      <Field label="Her satıra bir kategori"><textarea className="textarea" rows={8} value={text} onChange={(e) => setText(e.target.value)} /></Field>
    </Modal>
  );
}

export default function Notes() {
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const notes = useDb((d) => d.notes);
  const users = useDb((d) => d.users);
  const categories = useDb((d) => d.lists.noteCategories);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [params, setParams] = useSearchParams();
  const sel = params.get('id');
  const setSel = (id: string | null) => { const p = new URLSearchParams(params); if (id) p.set('id', id); else p.delete('id'); setParams(p, { replace: !id }); };
  const [modal, setModal] = useState<{ open: boolean; note?: WorkNote | null }>({ open: false });
  const [cats, setCats] = useState(false);
  const canEdit = can('notes.manage');

  const allCats = useMemo(() => [...new Set([...categories, ...notes.map((n) => n.category)])], [categories, notes]);
  const list = useMemo(() => notes.filter((n) => (!cat || n.category === cat) && matches(q, n.title, n.body, n.category, ...n.tags))
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt.localeCompare(a.updatedAt)), [notes, q, cat]);
  const current = notes.find((n) => n.id === sel) ?? null;
  const uname = (id?: string) => users.find((u) => u.id === id)?.name ?? '—';

  const remove = async (n: WorkNote) => {
    if (await confirm({ title: 'Not silinsin mi?', message: `“${n.title}” kalıcı olarak silinecek.`, confirmText: 'Sil', danger: true })) { actions.deleteNote(n.id); setSel(null); toast('Not silindi.'); }
  };

  return (
    <>
      <PageHeader title="Çalışma Notları" description="Mevzuat görüşmeleri, yatırım teşvik ve DİİB notları gibi ekibin iş yaparken başvuracağı bilgiler."
        actions={<>
          <ExcelMenu sheet="notes" />
          {canEdit && <button className="btn btn-secondary" onClick={() => setCats(true)}><Settings2 size={16} /> Kategoriler</button>}
          {canEdit && <button className="btn btn-primary" onClick={() => setModal({ open: true, note: null })}><Plus size={16} /> Yeni not</button>}
        </>} />
      <div className={cx('notes-layout', current && 'has-selection')}>
        <div className="card notes-list">
          <div className="filters">
            <div className="filters__search"><Search size={15} /><input className="input" placeholder="Notlarda ara…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          </div>
          <div className="cat-chips">
            <button className={cx('cat-chip', !cat && 'active')} onClick={() => setCat('')}>Tümü <span>{notes.length}</span></button>
            {allCats.map((c) => <button key={c} className={cx('cat-chip', cat === c && 'active')} onClick={() => setCat(c === cat ? '' : c)}>{c} <span>{notes.filter((n) => n.category === c).length}</span></button>)}
          </div>
          {list.length === 0 ? <EmptyState icon={<BookOpen size={22} />} title="Not bulunamadı" text={canEdit ? 'İlk çalışma notunu ekleyin.' : undefined} /> : list.map((n) => (
            <button key={n.id} className={cx('note-item', sel === n.id && 'active')} onClick={() => setSel(n.id)}>
              <div className="row-between"><span className="strong ellipsis">{n.pinned && <Pin size={12} style={{ verticalAlign: -1, marginRight: 4 }} />}{n.title}</span></div>
              <div className="subtle ellipsis">{n.body.replace(/\*\*/g, '').slice(0, 120)}</div>
              <div className="note-item__meta"><span className="tag">{n.category}</span><span className="subtle">{uname(n.updatedBy ?? n.createdBy)} · {timeAgo(n.updatedAt)}</span></div>
            </button>
          ))}
        </div>
        <div className="notes-view">
          {!current ? (
            <div className="card"><EmptyState icon={<BookOpen size={24} />} title="Bir not seçin" text="Soldaki listeden okumak istediğiniz notu seçin." /></div>
          ) : (
            <>
              <div className="card">
                <div className="card__head">
                  <div style={{ minWidth: 0 }}>
                    <button className="btn btn-ghost btn-sm notes-back" onClick={() => setSel(null)}><X size={14} /> Listeye dön</button>
                    <h2 style={{ margin: '2px 0 6px' }}>{current.title}</h2>
                    <div className="row wrap gap-sm"><span className="tag">{current.category}</span>{current.tags.map((t) => <span key={t} className="tag tag--soft">#{t}</span>)}
                      {current.related && <EntityLink refValue={current.related} showType />}</div>
                    <div className="subtle" style={{ marginTop: 6 }}>Yazan {uname(current.createdBy)} · {fmtDate(current.createdAt)}{current.updatedBy ? ` · son düzenleyen ${uname(current.updatedBy)} (${timeAgo(current.updatedAt)})` : ''}</div>
                  </div>
                  {canEdit && <div className="row gap-sm">
                    <button className="btn btn-ghost btn-icon" title={current.pinned ? 'Sabitlemeyi kaldır' : 'Üste sabitle'} onClick={() => actions.saveNote({ ...current, pinned: !current.pinned })}>{current.pinned ? <PinOff size={16} /> : <Pin size={16} />}</button>
                    <button className="btn btn-secondary" onClick={() => setModal({ open: true, note: current })}><Pencil size={15} /> Düzenle</button>
                    <button className="btn btn-danger-ghost btn-icon" onClick={() => void remove(current)} aria-label="Sil"><Trash2 size={15} /></button>
                  </div>}
                </div>
                <div className="card__body rich" dangerouslySetInnerHTML={{ __html: richText(current.body) }} />
              </div>
              {can('files.view') && <div style={{ marginTop: 16 }}><FileManager owner={{ type: 'note', id: current.id }} title="Ekler" description="Nota ait mevzuat metni, resmi yazı, sunum vb." /></div>}
            </>
          )}
        </div>
      </div>
      <NoteModal open={modal.open} note={modal.note} onClose={() => setModal({ open: false })} />
      <CategoriesModal open={cats} onClose={() => setCats(false)} />
    </>
  );
}
