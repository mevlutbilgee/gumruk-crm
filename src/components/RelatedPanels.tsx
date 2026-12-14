// Müşteri / aday / kişi sayfalarında ilişkili kayıt panelleri.
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Briefcase, CalendarPlus, CheckCircle2, Circle, FilePlus2, FileSignature, History, Link2, Plus, UserPlus } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import type { CalendarEvent, Contact, EntityRef } from '@/data/types';
import { DOC_STATUS, EVENT_KINDS, JOB_STATUS, PRIORITY } from '@/lib/constants';
import { cx, fmtDate, fmtMoney, relativeDays, today } from '@/lib/utils';
import { docTotals } from '@/lib/documents';
import { Avatar, Badge, EmptyState, Modal, useToast } from './ui';
import { ContactModal } from './ContactModal';
import { EntityPicker, MoodBadge } from './Extras';
import { EventModal } from './EventModal';
import { WhatsAppButton } from './Contact';

const sameRef = (a: EntityRef | undefined, b: EntityRef) => !!a && a.type === b.type && a.id === b.id;
const relatedQuery = (r: EntityRef) => `related=${r.type}:${r.id}`;

// ---------------- Firma çalışanları ----------------
function LinkContactModal({ open, onClose, company }: { open: boolean; onClose: () => void; company: { ref: EntityRef & { type: 'customer' | 'lead' }; name: string } }) {
  const toast = useToast();
  const [pick, setPick] = useState<EntityRef | undefined>();
  const [title, setTitle] = useState('');
  const save = () => {
    if (!pick) { toast('Kişi seçin.', 'error'); return; }
    actions.changeEmployer(pick.id, { entityType: company.ref.type, entityId: company.ref.id, companyName: company.name, title: title.trim() || undefined });
    toast('Kişi firmaya bağlandı; önceki firması geçmişe eklendi.');
    setPick(undefined); setTitle(''); onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title="Var olan kişiyi bağla" subtitle={`Seçilen kişinin şu anki firması “${company.name}” olarak güncellenir; eski firması geçmişte kalır.`}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Bağla</button></>}>
      <div className="form-grid">
        <div className="field span-2"><label>Kişi</label><EntityPicker value={pick} onChange={setPick} types={['contact']} placeholder="Ad, soyad veya firma ara…" /></div>
        <div className="field span-2"><label>Bu firmadaki ünvanı</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      </div>
    </Modal>
  );
}

export function CompanyContacts({ company }: { company: { ref: EntityRef & { type: 'customer' | 'lead' }; name: string } }) {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const all = useDb((d) => d.contacts);
  const [add, setAdd] = useState(false);
  const [link, setLink] = useState(false);
  const isHere = (c: Contact, current: boolean) => c.employments.some((e) => e.entityType === company.ref.type && e.entityId === company.ref.id && e.current === current);
  const current = all.filter((c) => isHere(c, true));
  const former = all.filter((c) => !isHere(c, true) && isHere(c, false));
  const row = (c: Contact, isFormer: boolean) => {
    const here = c.employments.find((e) => e.entityType === company.ref.type && e.entityId === company.ref.id);
    const now = c.employments.find((e) => e.current);
    return (
      <div key={c.id} className="list-item clickable" onClick={() => navigate(`/contacts/${c.id}`)}>
        <Avatar name={`${c.firstName} ${c.lastName}`} size="sm" />
        <div className="list-item__main">
          <div className="list-item__title">{c.firstName} {c.lastName} <MoodBadge mood={c.mood} /></div>
          <div className="list-item__sub">
            {here?.title || 'Ünvan yok'}
            {isFormer && <> · <History size={11} style={{ verticalAlign: -1 }} /> ayrıldı {here?.endDate ? fmtDate(here.endDate) : ''}{now ? ` · şimdi ${now.companyName}` : ''}</>}
          </div>
        </div>
        <div className="row gap-sm" onClick={(e) => e.stopPropagation()}>
          {c.phone && <a className="btn btn-ghost btn-sm" href={`tel:${c.phone.replace(/\s/g, '')}`}>{c.phone}</a>}
          {c.phone && <WhatsAppButton phone={c.phone} />}
          {c.email && <a className="btn btn-ghost btn-sm hide-sm" href={`mailto:${c.email}`}>{c.email}</a>}
        </div>
      </div>
    );
  };
  return (
    <div className="card">
      <div className="card__head">
        <div><h3>Çalışanlar</h3><div className="subtle">Bu firmada çalışan kişiler; ayrılanlar aşağıda geçmiş olarak durur.</div></div>
        {can('contacts.manage') && <div className="row gap-sm wrap">
          <button className="btn btn-secondary btn-sm" onClick={() => setLink(true)}><Link2 size={14} /> Var olanı bağla</button>
          <button className="btn btn-primary btn-sm" onClick={() => setAdd(true)}><UserPlus size={14} /> Kişi ekle</button>
        </div>}
      </div>
      {current.length === 0 ? <EmptyState title="Kayıtlı çalışan yok" text="Firmadaki kişileri ekleyerek tüm ilgilileri tek yerden görün." /> : current.map((c) => row(c, false))}
      {former.length > 0 && <>
        <div className="list-group-title">Eski çalışanlar ({former.length})</div>
        {former.map((c) => row(c, true))}
      </>}
      <ContactModal open={add} onClose={() => setAdd(false)} company={company} />
      <LinkContactModal open={link} onClose={() => setLink(false)} company={company} />
    </div>
  );
}

// ---------------- Takvim ----------------
export function eventDateTime(e: Pick<CalendarEvent, 'date' | 'time'>) { return `${e.date}T${e.time ?? '09:00'}`; }

export function RelatedEvents({ related }: { related: EntityRef }) {
  const { can } = usePermissions();
  const all = useDb((d) => d.events);
  const users = useDb((d) => d.users);
  const [modal, setModal] = useState<{ open: boolean; ev?: CalendarEvent | null }>({ open: false });
  const T = today();
  const list = useMemo(() => all.filter((e) => sameRef(e.related, related)).sort((a, b) => eventDateTime(b).localeCompare(eventDateTime(a))), [all, related.type, related.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const upcoming = list.filter((e) => e.date >= T).reverse();
  const past = list.filter((e) => e.date < T);
  const item = (e: CalendarEvent) => (
    <div key={e.id} className={cx('list-item clickable', e.done && 'task-done')} onClick={() => setModal({ open: true, ev: e })}>
      <span className="event-dot" style={{ background: EVENT_KINDS[e.kind].color }} />
      <div className="list-item__main">
        <div className="list-item__title">{e.title}</div>
        <div className="list-item__sub">{fmtDate(e.date)}{e.time ? ` · ${e.time}` : ' · tüm gün'} · {EVENT_KINDS[e.kind].label} · {relativeDays(e.date)}{e.location ? ` · ${e.location}` : ''}</div>
      </div>
      <div className="avatar-stack">{e.userIds.slice(0, 3).map((id) => { const u = users.find((x) => x.id === id); return u ? <Avatar key={id} name={u.name} size="sm" /> : null; })}</div>
    </div>
  );
  return (
    <div className="card">
      <div className="card__head">
        <div><h3>Takvim</h3><div className="subtle">Toplantı, ziyaret, arama ve hatırlatıcılar</div></div>
        {can('calendar.manage') && <button className="btn btn-primary btn-sm" onClick={() => setModal({ open: true, ev: null })}><CalendarPlus size={14} /> Takvime ekle</button>}
      </div>
      {list.length === 0 ? <EmptyState title="Planlanmış etkinlik yok" /> : <>
        {upcoming.length > 0 && <><div className="list-group-title">Yaklaşan</div>{upcoming.map(item)}</>}
        {past.length > 0 && <><div className="list-group-title">Geçmiş</div>{past.slice(0, 15).map(item)}</>}
      </>}
      <EventModal open={modal.open} event={modal.ev} onClose={() => setModal({ open: false })} defaults={{ related }} />
    </div>
  );
}

// ---------------- İşler ----------------
export function RelatedJobs({ related }: { related: EntityRef }) {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const all = useDb((d) => d.jobs);
  const users = useDb((d) => d.users);
  const list = all.filter((j) => sameRef(j.related, related));
  return (
    <div className="card">
      <div className="card__head">
        <div><h3>İşler</h3><div className="subtle">DİİB, teşvik ve diğer takipli işler</div></div>
        {can('jobs.manage') && related.type !== 'contact' && <Link to={`/jobs/new?${relatedQuery(related)}`} className="btn btn-primary btn-sm"><Plus size={14} /> Yeni iş</Link>}
      </div>
      {list.length === 0 ? <EmptyState icon={<Briefcase size={22} />} title="İş kaydı yok" /> : list.map((j) => {
        const st = JOB_STATUS.find((s) => s.key === j.status)!;
        const done = j.steps.filter((s) => s.done).length;
        const owner = users.find((u) => u.id === j.ownerId);
        return (
          <div key={j.id} className="list-item clickable" onClick={() => navigate(`/jobs/${j.id}`)}>
            <div className="list-item__main">
              <div className="list-item__title">{j.code} · {j.title} <Badge tone={st.tone}>{st.label}</Badge></div>
              <div className="list-item__sub">{j.type} · {done}/{j.steps.length} adım{j.dueDate ? ` · teslim ${fmtDate(j.dueDate)}` : ''}</div>
              {j.steps.length > 0 && <div className="progress" style={{ marginTop: 6 }}><span style={{ width: `${(done / j.steps.length) * 100}%` }} /></div>}
            </div>
            <Badge tone={PRIORITY[j.priority].tone}>{PRIORITY[j.priority].label}</Badge>
            {owner && <Avatar name={owner.name} size="sm" />}
          </div>
        );
      })}
    </div>
  );
}

// ---------------- Teklif & sözleşme ----------------
export function RelatedDocuments({ related }: { related: EntityRef }) {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const all = useDb((d) => d.documents);
  const list = all.filter((x) => sameRef(x.related, related)).sort((a, b) => b.issueDate.localeCompare(a.issueDate));
  return (
    <div className="card">
      <div className="card__head">
        <div><h3>Teklif & Sözleşmeler</h3><div className="subtle">Bu firmaya hazırlanan belgeler</div></div>
        {can('documents.manage') && <div className="row gap-sm wrap">
          <Link to={`/documents/new?kind=proposal&${relatedQuery(related)}`} className="btn btn-primary btn-sm"><FilePlus2 size={14} /> Teklif hazırla</Link>
          <Link to={`/documents/new?kind=contract&${relatedQuery(related)}`} className="btn btn-secondary btn-sm"><FileSignature size={14} /> Sözleşme</Link>
        </div>}
      </div>
      {list.length === 0 ? <EmptyState title="Belge yok" text="Şablondan birkaç tıkla teklif veya sözleşme hazırlayabilirsiniz." /> : list.map((d) => (
        <div key={d.id} className="list-item clickable" onClick={() => navigate(`/documents/${d.id}`)}>
          {d.status === 'accepted' || d.status === 'signed' ? <CheckCircle2 size={18} color="var(--success)" /> : <Circle size={18} color="var(--text-3)" />}
          <div className="list-item__main">
            <div className="list-item__title">{d.number} · {d.title}</div>
            <div className="list-item__sub">{d.kind === 'proposal' ? 'Teklif' : 'Sözleşme'} · {fmtDate(d.issueDate)}{d.validUntil ? ` · geçerlilik ${fmtDate(d.validUntil)}` : ''}</div>
          </div>
          <div className="right"><div className="strong num">{fmtMoney(docTotals(d).total)}</div><Badge tone={DOC_STATUS[d.status].tone}>{DOC_STATUS[d.status].label}</Badge></div>
        </div>
      ))}
    </div>
  );
}
