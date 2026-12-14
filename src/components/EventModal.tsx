// Takvim etkinliği / hatırlatıcı oluşturma ve düzenleme.
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import type { CalendarEvent, EntityRef, EventKind } from '@/data/types';
import { EVENT_KINDS, REMIND_OPTIONS } from '@/lib/constants';
import { today } from '@/lib/utils';
import { DictateTextarea, EntityPicker } from './Extras';
import { ChipSelect, Field, Modal, useConfirm, useToast } from './ui';

type Draft = Omit<CalendarEvent, 'id' | 'createdAt' | 'createdBy'>;

export function EventModal({ open, onClose, event, defaults }: {
  open: boolean; onClose: () => void; event?: CalendarEvent | null; defaults?: Partial<Draft>;
}) {
  const { user, can } = usePermissions();
  const toast = useToast();
  const confirm = useConfirm();
  const users = useDb((d) => d.users.filter((u) => u.active));
  const blank = (): Draft => ({ title: '', kind: 'meeting', date: today(), time: '10:00', duration: 60, userIds: user ? [user.id] : [], remindBefore: 30, ...defaults });
  const [f, setF] = useState<Draft>(blank);
  const [allDay, setAllDay] = useState(false);
  useEffect(() => {
    if (!open) return;
    const d = event ? { ...event } : blank();
    setF(d); setAllDay(!d.time);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, event]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF((x) => ({ ...x, [k]: v }));
  const canEdit = can('calendar.manage');

  const save = () => {
    if (!f.title.trim()) { toast('Başlık girin.', 'error'); return; }
    if (!f.userIds.length) { toast('En az bir ekip üyesi seçin.', 'error'); return; }
    actions.saveEvent({ ...f, id: event?.id, title: f.title.trim(), time: allDay ? undefined : f.time || undefined, duration: allDay ? undefined : f.duration, location: f.location?.trim() || undefined, description: f.description?.trim() || undefined });
    toast(event ? 'Etkinlik güncellendi.' : 'Takvime eklendi.');
    onClose();
  };
  const remove = async () => {
    if (event && await confirm({ title: 'Etkinlik silinsin mi?', message: `“${event.title}” takvimden kaldırılacak.`, confirmText: 'Sil', danger: true })) { actions.deleteEvent(event.id); toast('Silindi.'); onClose(); }
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title={event ? 'Etkinliği Düzenle' : 'Takvime Ekle'} subtitle="Seçilen ekip üyeleri takvimlerinde görür ve zamanı gelince uyarılır."
      footer={<>
        {event && canEdit && <button className="btn btn-danger-ghost" onClick={remove} style={{ marginRight: 'auto' }}><Trash2 size={15} /> Sil</button>}
        <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
        {canEdit && <button className="btn btn-primary" onClick={save}>Kaydet</button>}
      </>}>
      <div className="form-grid">
        <Field label="Başlık" required className="span-2"><input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} autoFocus placeholder="Örn. Ege Lojistik ziyareti" /></Field>
        <Field label="Tür" className="span-2">
          <div className="kind-picker">
            {(Object.entries(EVENT_KINDS) as [EventKind, { label: string; color: string }][]).map(([k, v]) => (
              <button key={k} type="button" className={f.kind === k ? 'active' : ''} style={{ ['--k' as string]: v.color }} onClick={() => set('kind', k)}>{v.label}</button>
            ))}
          </div>
        </Field>
        <Field label="Tarih"><input type="date" className="input" value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
        <Field label="Saat">
          <div className="row gap-sm">
            <input type="time" className="input" value={allDay ? '' : f.time ?? ''} disabled={allDay} onChange={(e) => set('time', e.target.value)} />
            <label className="check nowrap"><input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Tüm gün</label>
          </div>
        </Field>
        {!allDay && (
          <Field label="Süre">
            <select className="select" value={f.duration ?? 60} onChange={(e) => set('duration', Number(e.target.value))}>
              {[15, 30, 45, 60, 90, 120, 180, 240, 480].map((m) => <option key={m} value={m}>{m < 60 ? `${m} dk` : `${m / 60} saat`}</option>)}
            </select>
          </Field>
        )}
        <Field label="Hatırlatma" hint={allDay ? 'Tüm gün etkinliklerde saat 09:00 baz alınır.' : undefined}>
          <select className="select" value={f.remindBefore ?? ''} onChange={(e) => set('remindBefore', e.target.value === '' ? undefined : Number(e.target.value))}>
            <option value="">Hatırlatma yok</option>{REMIND_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Ekip üyeleri" required className="span-2">
          <ChipSelect value={f.userIds} onChange={(v) => set('userIds', v)} options={users.map((u) => ({ value: u.id, label: u.name }))} />
        </Field>
        <Field label="İlgili kayıt" className="span-2"><EntityPicker value={f.related} onChange={(r) => set('related', r as EntityRef | undefined)} types={['customer', 'lead', 'contact', 'job']} /></Field>
        <Field label="Yer" className="span-2"><input className="input" value={f.location ?? ''} onChange={(e) => set('location', e.target.value)} placeholder="Adres, ofis veya toplantı bağlantısı" /></Field>
        <Field label="Açıklama" className="span-2"><DictateTextarea value={f.description ?? ''} onChange={(v) => set('description', v)} /></Field>
        {event && <label className="check span-2"><input type="checkbox" checked={!!f.done} onChange={(e) => set('done', e.target.checked)} /> Tamamlandı</label>}
      </div>
    </Modal>
  );
}
