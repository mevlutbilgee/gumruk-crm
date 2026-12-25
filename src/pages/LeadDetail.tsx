import { useMemo, useState } from 'react';
import { CertDocs } from '@/components/CertLookup';
import { ContactActions, PhoneWithWhatsApp } from '@/components/Contact';
import { listHref } from '@/lib/hooks';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRightLeft, Calendar, Globe, Mail, MapPin, Navigation, Pencil, Send, Trash2 } from 'lucide-react';
import { mapsUrl, MoodBadge, SocialButtons } from '@/components/Extras';
import FileManager from '@/components/FileManager';
import { CompanyContacts, RelatedDocuments, RelatedEvents, RelatedJobs } from '@/components/RelatedPanels';
import { actions, useDb, usePermissions } from '@/data/store';
import { CYCLE_LABELS, LEAD_QUESTIONS, LEAD_SOURCES, LEAD_STAGES, STAGE_MAP } from '@/lib/constants';
import { applyDiscount, cx, fmtDate, fmtMoney, listPriceFor, today } from '@/lib/utils';
import { Avatar, Badge, CertBadges, EmptyState, PageHeader, useConfirm, useToast } from '@/components/ui';
import ActivityFeed from '@/components/ActivityFeed';
import TaskList from '@/components/TaskList';
import { leadValue } from './Leads';

export const followTone = (s: string) => (/pasif|olumsuz|iptal/i.test(s) ? 'neutral' as const : /takip/i.test(s) ? 'primary' as const : 'info' as const);

export default function LeadDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const l = useDb((d) => d.leads.find((x) => x.id === id));
  const packages = useDb((d) => d.packages);
  const users = useDb((d) => d.users);
  const allTasks = useDb((d) => d.tasks);
  const tasks = useMemo(() => allTasks.filter((t) => t.relatedType === 'lead' && t.relatedId === id), [allTasks, id]);
  const [tab, setTab] = useState<'activity' | 'tasks' | 'contacts' | 'calendar' | 'jobs' | 'docs' | 'files'>('activity');
  const counts = useDb((d) => ({
    contacts: d.contacts.filter((c) => c.employments.some((e) => e.current && e.entityType === 'lead' && e.entityId === id)).length,
    jobs: d.jobs.filter((j) => j.related?.type === 'lead' && j.related.id === id && !['done', 'cancelled'].includes(j.status)).length,
    docs: d.documents.filter((x) => x.related?.type === 'lead' && x.related.id === id).length,
    events: d.events.filter((x) => x.related?.type === 'lead' && x.related.id === id && !x.done && x.date >= today()).length,
    files: d.files.filter((f) => f.owner?.type === 'lead' && f.owner.id === id).length,
  }));

  if (!l) return <div className="card"><EmptyState title="Aday bulunamadı" action={<Link to="/leads" className="btn btn-secondary">Listeye dön</Link>} /></div>;
  const pkgMap = new Map(packages.map((p) => [p.id, p]));
  const owner = users.find((u) => u.id === l.ownerId);
  const stage = STAGE_MAP[l.stage];
  const canEdit = can('leads.edit');

  const convert = async () => {
    if (!(await confirm({ title: 'Müşteriye dönüştür', message: <>“{l.companyName}” müşteri olarak kaydedilecek ve {l.interests.length} paket için ödeme planı oluşturulacak. Vergi bilgilerini müşteri kartından tamamlayabilirsiniz.</>, confirmText: 'Dönüştür' }))) return;
    const c = actions.convertLead(l.id);
    if (c) { toast('Aday müşteriye dönüştürüldü.'); navigate(`/customers/${c.id}/edit`); }
  };
  const remove = async () => {
    if (await confirm({ title: 'Aday silinsin mi?', message: `“${l.companyName}” kalıcı olarak silinecek.`, confirmText: 'Sil', danger: true })) {
      actions.deleteLead(l.id); toast('Aday silindi.'); navigate(listHref('/leads'));
    }
  };

  const activeStages = LEAD_STAGES.filter((s) => s.key !== 'lost');
  const idx = activeStages.findIndex((s) => s.key === l.stage);

  return (
    <>
      <PageHeader back={{ to: listHref('/leads'), label: 'Potansiyel Müşteriler' }} crumbs={<><Link to={listHref('/leads')}>Potansiyel Müşteriler</Link> / <span>{l.companyName}</span></>} title="" />
      <div className="card" style={{ marginTop: -18, marginBottom: 20 }}>
        <div className="profile">
          <Avatar name={l.companyName} size="lg" />
          <div className="profile__main">
            <div className="profile__name">{l.companyName} <Badge tone={stage.tone} dot>{stage.label}</Badge>
              {l.followStatus && <Badge tone={followTone(l.followStatus)}>{l.followStatus}</Badge>}
              {l.planning && <Badge tone="info">{l.planning}</Badge>}
              {l.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>
            <div className="profile__meta">
              {l.leadCode && <span className="num">#{l.leadCode}</span>}
              <span><MapPin size={14} /> {l.city || '—'}{l.district ? ` / ${l.district}` : ''}</span>
              {l.email && <span><Mail size={14} /> <a href={`mailto:${l.email}`}>{l.email}</a></span>}
              {l.phone && <PhoneWithWhatsApp phone={l.phone} />}
              {l.website && <span><Globe size={14} /> <a href={/^https?:/.test(l.website) ? l.website : `https://${l.website}`} target="_blank" rel="noopener noreferrer">{l.website}</a></span>}
              {mapsUrl(l) && <span><Navigation size={14} /> <a href={mapsUrl(l)!} target="_blank" rel="noopener noreferrer">Haritada aç</a></span>}
              <span><Calendar size={14} /> Kayıt: {fmtDate(l.createdAt)}</span>
              {l.mood && <span>Tutum: <MoodBadge mood={l.mood} withLabel /></span>}
            </div>
            <SocialButtons social={l.social} />
          </div>
          <ContactActions phone={l.phone} email={l.email} />
          <div className="row wrap profile__actions">
            {can('messages.send') && l.email && !l.convertedCustomerId && <button className="btn btn-secondary" title="Şablon ve değişkenlerle e-posta" onClick={() => navigate('/messages?tab=compose', { state: { audience: 'leads', ids: [l.id] } })}><Send size={15} /> Bilgilendirme gönder</button>}
            {l.convertedCustomerId ? (
              <Link to={`/customers/${l.convertedCustomerId}`} className="btn btn-secondary profile__primary">Müşteri kartına git</Link>
            ) : can('customers.create') && l.stage !== 'lost' && (
              <button className="btn btn-success profile__primary" onClick={convert}><ArrowRightLeft size={15} /> Müşteriye dönüştür</button>
            )}
            {canEdit && <Link to={`/leads/${l.id}/edit`} className="btn btn-secondary"><Pencil size={15} /> Düzenle</Link>}
            {can('leads.delete') && <button className="btn btn-danger-ghost profile__delete" onClick={remove} aria-label="Adayı sil" title="Sil"><Trash2 size={15} /></button>}
          </div>
        </div>
        {/* Aşama ilerlemesi */}
        <div style={{ padding: '0 22px 20px' }}>
          <div className="stage-bar">
            {activeStages.map((s, i) => (
              <button key={s.key} disabled={!canEdit || !!l.convertedCustomerId}
                onClick={() => { actions.moveLead(l.id, s.key, s.probability); toast(`Aşama: ${s.label}`); }}
                style={{
                  cursor: canEdit ? 'pointer' : 'default',
                  borderRadius: i === 0 ? '8px 0 0 8px' : i === activeStages.length - 1 ? '0 8px 8px 0' : 0,
                  background: l.stage !== 'lost' && i <= idx ? 'var(--primary)' : 'var(--surface-3)',
                  color: l.stage !== 'lost' && i <= idx ? '#fff' : 'var(--text-2)',
                }}>{s.label}</button>
            ))}
            {canEdit && l.stage !== 'lost' && !l.convertedCustomerId && (
              <button className="btn btn-danger-ghost btn-sm" onClick={() => navigate(`/leads/${l.id}/edit`)}>Kaybedildi</button>
            )}
          </div>
          {l.stage === 'lost' && <div className="callout tone-danger" style={{ marginTop: 10 }}>Kaybedildi · Neden: {l.lostReason ?? '—'}</div>}
        </div>
        <div className="profile__stats">
          <div className="profile__stat"><div className="v">{fmtMoney(leadValue(l, pkgMap))}</div><div className="l">Tahmini yıllık değer</div></div>
          <div className="profile__stat"><div className="v">%{l.probability}</div><div className="l">Kazanma olasılığı</div></div>
          <div className="profile__stat"><div className="v">{fmtMoney(leadValue(l, pkgMap) * l.probability / 100)}</div><div className="l">Ağırlıklı değer</div></div>
          <div className="profile__stat"><div className="v">{fmtDate(l.expectedCloseDate)}</div><div className="l">Tahmini kapanış</div></div>
        </div>
      </div>

      <div className="grid grid-main">
        <div>
          <div className="tabs">
            {([
              ['activity', 'Aktiviteler', undefined],
              ['tasks', 'Yapılacaklar', tasks.filter((t) => !t.done).length],
              ...(can('contacts.view') ? [['contacts', 'Kişiler', counts.contacts] as const] : []),
              ...(can('calendar.view') ? [['calendar', 'Takvim', counts.events] as const] : []),
              ...(can('documents.view') ? [['docs', 'Teklifler', counts.docs] as const] : []),
              ...(can('jobs.view') ? [['jobs', 'İşler', counts.jobs] as const] : []),
              ...(can('files.view') ? [['files', 'Dosyalar', counts.files] as const] : []),
            ] as const).map(([k, lbl, n]) => (
              <button key={k} className={cx('tab', tab === k && 'active')} onClick={() => setTab(k)}>{lbl}{n !== undefined && <span className="count">{n}</span>}</button>
            ))}
          </div>
          {tab === 'activity' && <ActivityFeed entityType="lead" entityId={l.id} canEdit={canEdit} />}
          {tab === 'tasks' && <div className="card"><TaskList tasks={tasks} relatedType="lead" relatedId={l.id} /></div>}
          {tab === 'contacts' && <CompanyContacts company={{ ref: { type: 'lead', id: l.id }, name: l.companyName }} />}
          {tab === 'calendar' && <RelatedEvents related={{ type: 'lead', id: l.id }} />}
          {tab === 'docs' && <RelatedDocuments related={{ type: 'lead', id: l.id }} />}
          {tab === 'jobs' && <RelatedJobs related={{ type: 'lead', id: l.id }} />}
          {tab === 'files' && <FileManager owner={{ type: 'lead', id: l.id }} />}
        </div>
        <div className="stack">
          <div className="card">
            <div className="card__head"><h3>Teklif Edilen Hizmetler</h3></div>
            {l.interests.length === 0 ? <EmptyState title="Paket seçilmedi" /> : l.interests.map((i) => {
              const p = pkgMap.get(i.packageId);
              const list = listPriceFor(p, i.billingCycle);
              const net = applyDiscount(list, i.discountType, i.discountValue);
              return (
                <div className="list-item" key={i.packageId}>
                  <span className="dot" style={{ background: p?.color, width: 10, height: 10 }} />
                  <div className="list-item__main"><div className="list-item__title">{p?.name}</div><div className="list-item__sub">{CYCLE_LABELS[i.billingCycle]}{i.discountValue ? ` · ${i.discountType === 'percent' ? `%${i.discountValue}` : fmtMoney(i.discountValue)} indirim` : ''}</div></div>
                  <div className="right"><div className="strong num">{fmtMoney(net)}</div>{net !== list && <div className="subtle" style={{ textDecoration: 'line-through' }}>{fmtMoney(list)}</div>}</div>
                </div>
              );
            })}
          </div>
          <div className="card">
            <div className="card__head"><h3>Ön Değerlendirme</h3></div>
            <div className="card__body qa-list">
              {LEAD_QUESTIONS.map((q) => {
                const v = l.profile?.[q.key];
                return <div key={q.key}><span>{q.label}</span>{v === undefined ? <span className="subtle">—</span> : <Badge tone={v ? 'success' : 'neutral'}>{v ? 'Evet' : 'Hayır'}</Badge>}</div>;
              })}
            </div>
          </div>
          <div className="card">
            <div className="card__head"><h3>Detaylar</h3></div>
            <div className="card__body">
              <dl className="dl">
                <dt>İlgili kişi</dt><dd>{l.contactName || '—'}{l.contactTitle && <div className="subtle">{l.contactTitle}</div>}</dd>
                <dt>Sektör</dt><dd>{l.sector || '—'}</dd>
                <dt>Durum</dt><dd>{l.followStatus || '—'}</dd>
                <dt>Planlama</dt><dd>{l.planning || '—'}</dd>
                <dt>Son iletişim</dt><dd>{fmtDate(l.lastContactDate)}</dd>
                <dt>Son görüşme</dt><dd>{fmtDate(l.lastMeetingDate)}</dd>
                <dt>Referans</dt><dd>{l.reference || '—'}</dd>
                <dt>Adres</dt><dd>{l.address || '—'}</dd>
                  <dt>Sahip olduğu sertifikalar</dt><dd><CertBadges codes={l.certificates} /><CertDocs taxNumber={l.taxNumber} companyName={l.companyName} /></dd>
                <dt>Vergi no</dt><dd className="num">{[l.taxNumber, l.taxOffice].filter(Boolean).join(' · ') || '—'}</dd>
                <dt>Kaynak türü</dt><dd>{LEAD_SOURCES[l.source]}</dd>
                <dt>Temsilci</dt><dd>{owner?.name ?? '—'}</dd>
                <dt>Son güncelleme</dt><dd>{fmtDate(l.updatedAt)}</dd>
                {l.notes && <><dt>Notlar</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{l.notes}</dd></>}
              </dl>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
