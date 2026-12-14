import { useEffect, useState } from 'react';
import { GripVertical, ListChecks, Plus, X } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import { addDays, today, uid } from '@/lib/utils';
import type { ChecklistItem, Task, TaskPriority } from '@/data/types';
import { DictateTextarea } from './Extras';
import { Field, Modal, useToast } from './ui';

/** Alt adımlar (yapılacaklar) düzenleyici */
function ChecklistEditor({ items, onChange }: { items: ChecklistItem[]; onChange: (v: ChecklistItem[]) => void }) {
  const [text, setText] = useState('');
  const add = () => { const t = text.trim(); if (!t) return; onChange([...items, { id: uid('ck_'), text: t, done: false }]); setText(''); };
  return (
    <div className="checklist-editor">
      {items.map((it, i) => (
        <div key={it.id} className="checklist-editor__row">
          <GripVertical size={14} className="muted" />
          <input type="checkbox" checked={it.done} onChange={(e) => onChange(items.map((x) => (x.id === it.id ? { ...x, done: e.target.checked } : x)))} />
          <input className="input" value={it.text} onChange={(e) => onChange(items.map((x) => (x.id === it.id ? { ...x, text: e.target.value } : x)))} />
          <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={i === 0} onClick={() => { const n = [...items]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; onChange(n); }} aria-label="Yukarı">↑</button>
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => onChange(items.filter((x) => x.id !== it.id))} aria-label="Adımı sil"><X size={14} /></button>
        </div>
      ))}
      <div className="checklist-editor__row">
        <ListChecks size={14} className="muted" />
        <input className="input" value={text} placeholder="Alt adım ekle ve Enter'a basın…" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <button type="button" className="btn btn-secondary btn-sm" onClick={add}><Plus size={14} /> Ekle</button>
      </div>
    </div>
  );
}

export default function TaskModal({ open, onClose, task, relatedType, relatedId }: {
  open: boolean; onClose: () => void; task?: Task | null; relatedType?: 'customer' | 'lead'; relatedId?: string;
}) {
  const { user } = usePermissions();
  const toast = useToast();
  const users = useDb((d) => d.users.filter((u) => u.active));
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  type F = Omit<Task, 'id' | 'createdAt' | 'createdBy' | 'description' | 'checklist'> & { description: string; checklist: ChecklistItem[] };
  const blank = (): F => ({
    title: '', description: '', dueDate: addDays(today(), 1), priority: 'medium' as TaskPriority, done: false,
    assigneeId: user?.id ?? '', relatedType, relatedId, checklist: [],
  });
  const [f, setF] = useState<F>(blank);
  useEffect(() => { if (open) setF(task ? { ...task, description: task.description ?? '', checklist: task.checklist ?? [] } : blank()); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task]);
  const remindTime = f.remindAt ? f.remindAt.slice(11, 16) : '';

  const relatedValue = f.relatedType && f.relatedId ? `${f.relatedType}:${f.relatedId}` : '';
  const save = () => {
    if (!f.title.trim()) { toast('Görev başlığı girin.', 'error'); return; }
    const checklist = f.checklist.filter((c) => c.text.trim());
    actions.saveTask({ ...f, id: task?.id, title: f.title.trim(), description: f.description || undefined, checklist: checklist.length ? checklist : undefined });
    toast(task ? 'Görev güncellendi.' : 'Görev oluşturuldu.');
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title={task ? 'Görevi Düzenle' : 'Yeni Görev'} footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      <button className="btn btn-primary" onClick={save}>Kaydet</button>
    </>}>
      <div className="form-grid">
        <Field label="Başlık" required className="span-2">
          <input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus />
        </Field>
        <Field label="Son tarih">
          <input type="date" className="input" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value, remindAt: f.remindAt ? `${e.target.value}T${f.remindAt.slice(11, 16)}` : undefined })} />
        </Field>
        <Field label="Öncelik">
          <select className="select" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as TaskPriority })}>
            <option value="low">Düşük</option><option value="medium">Orta</option><option value="high">Yüksek</option>
          </select>
        </Field>
        <Field label="Atanan kişi">
          <select className="select" value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="İlgili kayıt">
          <select className="select" value={relatedValue} disabled={!!relatedId && !task} onChange={(e) => {
            const [t, id] = e.target.value.split(':');
            setF({ ...f, relatedType: (t || undefined) as Task['relatedType'], relatedId: id || undefined });
          }}>
            <option value="">— Yok —</option>
            <optgroup label="Müşteriler">{customers.map((c) => <option key={c.id} value={`customer:${c.id}`}>{c.companyName}</option>)}</optgroup>
            <optgroup label="Potansiyel">{leads.map((l) => <option key={l.id} value={`lead:${l.id}`}>{l.companyName}</option>)}</optgroup>
          </select>
        </Field>
        <Field label="Hatırlatma saati" hint="Son tarih günü bu saatte uyarı verilir">
          <input type="time" className="input" value={remindTime} onChange={(e) => setF({ ...f, remindAt: e.target.value ? `${f.dueDate}T${e.target.value}` : undefined })} />
        </Field>
        <Field label="Açıklama" className="span-2">
          <DictateTextarea value={f.description} onChange={(v) => setF({ ...f, description: v })} />
        </Field>
        <Field label="Yapılacaklar (alt adımlar)" className="span-2" hint="Ana işin alt açılımları; hepsi işaretlenince görev tamamlanır.">
          <ChecklistEditor items={f.checklist} onChange={(v) => setF({ ...f, checklist: v })} />
        </Field>
      </div>
    </Modal>
  );
}
