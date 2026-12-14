// Kişi ekleme / düzenleme ve firma değiştirme pencereleri.
import { useEffect, useState } from 'react';
import { actions, useDb, usePermissions } from '@/data/store';
import type { Contact, ContactKind, EntityRef, Employment } from '@/data/types';
import { CITIES, CONTACT_KINDS } from '@/lib/constants';
import { today } from '@/lib/utils';
import { DictateTextarea, EntityPicker, MoodPicker, SocialFields } from './Extras';
import { Field, Modal, useToast } from './ui';

type Draft = Omit<Contact, 'id' | 'createdAt' | 'updatedAt' | 'tags' | 'employments'> & { tags: string };

/** Firma seçimi: sistemdeki müşteri/aday veya serbest firma adı. */
export function CompanyInput({ value, name, onChange }: { value?: EntityRef; name: string; onChange: (ref: EntityRef | undefined, name: string) => void }) {
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const nameOf = (r: EntityRef) => (r.type === 'customer' ? customers.find((x) => x.id === r.id)?.companyName : leads.find((x) => x.id === r.id)?.companyName) ?? '';
  return (
    <div className="stack" style={{ gap: 6 }}>
      <EntityPicker value={value} types={['customer', 'lead']} placeholder="Müşteri veya potansiyel müşteri ara…" onChange={(r) => onChange(r, r ? nameOf(r) : '')} />
      {!value && <input className="input" value={name} placeholder="…ya da sistemde olmayan firma adını yazın" onChange={(e) => onChange(undefined, e.target.value)} />}
    </div>
  );
}

export function ContactModal({ open, onClose, contact, company, onSaved }: {
  open: boolean; onClose: () => void; contact?: Contact | null;
  /** Yeni kişi bir firma sayfasından ekleniyorsa */
  company?: { ref: EntityRef & { type: 'customer' | 'lead' }; name: string };
  onSaved?: (c: Contact) => void;
}) {
  const { user } = usePermissions();
  const toast = useToast();
  const users = useDb((d) => d.users.filter((u) => u.active));
  const blank = (): Draft => ({ firstName: '', lastName: '', kind: company ? 'employee' : 'employee', email: '', phone: '', phone2: '', city: '', district: '', address: '', birthday: '', tags: '', notes: '', ownerId: user?.id ?? '' });
  const [f, setF] = useState<Draft>(blank);
  const [emp, setEmp] = useState<{ ref?: EntityRef; name: string; title: string }>({ name: '', title: '' });
  useEffect(() => {
    if (!open) return;
    if (contact) { const { employments: _e, tags, ...rest } = contact; setF({ ...rest, tags: tags.join(', ') }); }
    else { setF(blank()); setEmp({ ref: company?.ref, name: company?.name ?? '', title: '' }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, contact]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF((x) => ({ ...x, [k]: v }));

  const save = () => {
    if (!f.firstName.trim() && !f.lastName.trim()) { toast('Ad veya soyad girin.', 'error'); return; }
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) { toast('Geçerli bir e-posta girin.', 'error'); return; }
    const opt = (v?: string) => (v && v.trim() ? v.trim() : undefined);
    const employments: Employment[] = contact ? contact.employments
      : emp.ref || emp.name.trim() ? [{ id: `em_${Date.now().toString(36)}`, entityType: emp.ref?.type as 'customer' | 'lead' | undefined, entityId: emp.ref?.id, companyName: emp.name.trim(), title: opt(emp.title), startDate: today(), current: true }] : [];
    const saved = actions.saveContact({
      ...f, id: contact?.id, firstName: f.firstName.trim(), lastName: f.lastName.trim(),
      email: opt(f.email), phone: opt(f.phone), phone2: opt(f.phone2), city: opt(f.city), district: opt(f.district), address: opt(f.address), birthday: opt(f.birthday), notes: opt(f.notes),
      tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean), employments,
    });
    toast(contact ? 'Kişi güncellendi.' : 'Kişi kaydedildi.');
    onSaved?.(saved);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title={contact ? 'Kişiyi Düzenle' : 'Yeni Kişi'} subtitle="Kişiler firmalardan bağımsız tutulur; firma değiştirdiğinde geçmişiyle birlikte izlenir."
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Kaydet</button></>}>
      <div className="form-grid">
        <Field label="Ad" required><input className="input" value={f.firstName} onChange={(e) => set('firstName', e.target.value)} autoFocus /></Field>
        <Field label="Soyad"><input className="input" value={f.lastName} onChange={(e) => set('lastName', e.target.value)} /></Field>
        <Field label="Kişi türü">
          <select className="select" value={f.kind} onChange={(e) => set('kind', e.target.value as ContactKind)}>
            {Object.entries(CONTACT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Sorumlu">
          <select className="select" value={f.ownerId} onChange={(e) => set('ownerId', e.target.value)}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        </Field>
        {!contact && f.kind !== 'individual' && (
          <>
            <Field label="Çalıştığı firma" className="span-2" hint="Firma değişikliğini daha sonra kişi kartından “Firma değiştir” ile yapabilirsiniz.">
              <CompanyInput value={emp.ref} name={emp.name} onChange={(ref, name) => setEmp((x) => ({ ...x, ref, name }))} />
            </Field>
            <Field label="Ünvan / görev" className="span-2"><input className="input" value={emp.title} onChange={(e) => setEmp((x) => ({ ...x, title: e.target.value }))} placeholder="Örn. Dış Ticaret Müdürü" /></Field>
          </>
        )}
        <Field label="Cep telefonu"><input className="input" inputMode="tel" value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} placeholder="0532 000 00 00" /></Field>
        <Field label="İş telefonu / dahili"><input className="input" inputMode="tel" value={f.phone2 ?? ''} onChange={(e) => set('phone2', e.target.value)} /></Field>
        <Field label="E-posta" className="span-2">
          <input className="input" type="email" value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} />
          <label className="check" style={{ marginTop: 6, fontSize: 12.5 }}><input type="checkbox" checked={!!f.emailOptOut} onChange={(e) => set('emailOptOut', e.target.checked)} /> Toplu bilgilendirme e-postası almak istemiyor</label>
        </Field>
        <Field label="İl">
          <select className="select" value={f.city ?? ''} onChange={(e) => set('city', e.target.value)}>
            <option value="">—</option>{CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="İlçe"><input className="input" value={f.district ?? ''} onChange={(e) => set('district', e.target.value)} /></Field>
        <Field label="Adres" className="span-2"><input className="input" value={f.address ?? ''} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="Doğum günü"><input type="date" className="input" value={f.birthday ?? ''} onChange={(e) => set('birthday', e.target.value)} /></Field>
        <Field label="Etiketler" hint="Virgülle ayırın"><input className="input" value={f.tags} onChange={(e) => set('tags', e.target.value)} /></Field>
        <Field label="Tutum" className="span-2"><MoodPicker value={f.mood} onChange={(m) => set('mood', m)} /></Field>
        <SocialFields value={f.social} onChange={(v) => set('social', v)} />
        <Field label="Notlar" className="span-2"><DictateTextarea value={f.notes ?? ''} onChange={(v) => set('notes', v)} /></Field>
      </div>
    </Modal>
  );
}

export function ChangeEmployerModal({ contact, onClose }: { contact: Contact | null; onClose: () => void }) {
  const toast = useToast();
  const [ref, setRef] = useState<EntityRef | undefined>();
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(today());
  useEffect(() => { if (contact) { setRef(undefined); setName(''); setTitle(''); setDate(today()); } }, [contact]);
  const cur = contact?.employments.find((e) => e.current);
  const save = () => {
    if (!contact) return;
    if (!ref && !name.trim()) { toast('Yeni firmayı seçin veya adını yazın.', 'error'); return; }
    actions.changeEmployer(contact.id, { entityType: ref?.type as 'customer' | 'lead' | undefined, entityId: ref?.id, companyName: name.trim(), title: title.trim() || undefined, startDate: date }, date);
    toast('Firma değişikliği kaydedildi; eski firma geçmişe eklendi.');
    onClose();
  };
  return (
    <Modal open={!!contact} onClose={onClose} title="Firma değiştir" subtitle={cur ? `Şu anki firma: ${cur.companyName}. Bu kayıt “eski firma” olarak geçmişte kalır.` : 'Kişiyi bir firmaya bağlayın.'}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Kaydet</button></>}>
      <div className="form-grid">
        <Field label="Yeni firma" className="span-2"><CompanyInput value={ref} name={name} onChange={(r, n) => { setRef(r); setName(n); }} /></Field>
        <Field label="Yeni ünvan"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Geçiş tarihi"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
