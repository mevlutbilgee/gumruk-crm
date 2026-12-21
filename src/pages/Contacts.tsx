// Kişiler: şirketlerden bağımsız şahıs kayıtları, firma geçmişi ile.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRightLeft, Briefcase, Building2, Cake, Contact as ContactIcon, Download, Filter, History, IdCard, Mail, MapPin, Pencil, Phone, Plus, Search, Send, Trash2, X } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import type { Contact, Employment } from '@/data/types';
import { CONTACT_KINDS, MOODS } from '@/lib/constants';
import { missingPrimaryContacts } from '@/lib/contactSync';
import { listHref, useQueryFilters } from '@/lib/hooks';
import { cx, downloadCSV, fmtDate, matches } from '@/lib/utils';
import { Avatar, Badge, EmptyState, FilterToggle, PageHeader, Pagination, SortTh, useCardTable, useConfirm, usePagination, useSort, useToast } from '@/components/ui';
import { ContactActions, WhatsAppButton } from '@/components/Contact';
import { ChangeEmployerModal, ContactModal } from '@/components/ContactModal';
import { MoodBadge, SocialButtons } from '@/components/Extras';
import FileManager from '@/components/FileManager';
import { RelatedEvents, RelatedJobs } from '@/components/RelatedPanels';
import { blobUrl } from '@/lib/fileStore';
import { ExcelMenu } from '@/components/ExcelMenu';

export const fullName = (c: Pick<Contact, 'firstName' | 'lastName'>) => `${c.firstName} ${c.lastName}`.trim();
export const currentJob = (c: Contact) => c.employments.find((e) => e.current);

function CompanyLink({ e }: { e?: Employment }) {
  if (!e) return <span className="subtle">—</span>;
  if (e.entityType && e.entityId) return <Link to={`/${e.entityType === 'customer' ? 'customers' : 'leads'}/${e.entityId}`} onClick={(ev) => ev.stopPropagation()}>{e.companyName}</Link>;
  return <span>{e.companyName || '—'}</span>;
}

const FILTER_KEYS = ['q', 'kind', 'company', 'mood', 'city', 'owner'] as const;

export default function Contacts() {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const contacts = useDb((d) => d.contacts);
  const users = useDb((d) => d.users);
  const missing = useDb(missingPrimaryContacts);
  const toast = useToast();
  const { values: f, set, clear, activeCount } = useQueryFilters(FILTER_KEYS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [modal, setModal] = useState(false);
  const cardRef = useCardTable();
  const filterCount = Object.entries(f).filter(([k, v]) => v && k !== 'q').length;

  const filtered = useMemo(() => contacts.filter((c) => {
    const cur = currentJob(c);
    return matches(f.q, fullName(c), c.email, c.phone, c.phone2, cur?.companyName, cur?.title, ...c.employments.map((e) => e.companyName)) &&
      (!f.kind || c.kind === f.kind) &&
      (!f.company || (f.company === 'customer' ? cur?.entityType === 'customer' : f.company === 'lead' ? cur?.entityType === 'lead' : f.company === 'none' ? !cur : f.company === 'moved' ? c.employments.some((e) => !e.current) : true)) &&
      (!f.mood || c.mood === f.mood) &&
      (!f.city || c.city === f.city) &&
      (!f.owner || c.ownerId === f.owner);
  }), [contacts, f.q, f.kind, f.company, f.mood, f.city, f.owner]);
  const { sorted, sort, toggle } = useSort(filtered, { key: 'name', dir: 'asc' }, {
    name: (c) => fullName(c), company: (c) => currentJob(c)?.companyName ?? '', created: (c) => c.createdAt,
  });
  const pg = usePagination(sorted, 20);
  const cities = useMemo(() => [...new Set(contacts.map((c) => c.city).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'tr')), [contacts]);

  const exportCsv = () => downloadCSV(`kisiler-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['Ad', 'Soyad', 'Tür', 'Firma', 'Ünvan', 'Telefon', 'İş telefonu', 'E-posta', 'İl', 'İlçe', 'Tutum', 'Eski firmalar', 'LinkedIn'],
    ...sorted.map((c) => {
      const cur = currentJob(c);
      return [c.firstName, c.lastName, CONTACT_KINDS[c.kind], cur?.companyName ?? '', cur?.title ?? '', c.phone ?? '', c.phone2 ?? '', c.email ?? '', c.city ?? '', c.district ?? '',
        MOODS.find((m) => m.key === c.mood)?.label ?? '', c.employments.filter((e) => !e.current).map((e) => e.companyName).join(' | '), c.social?.linkedin ?? ''];
    }),
  ]);

  return (
    <>
      <PageHeader title="Kişiler" description={`${contacts.length} kişi · firmalardan bağımsız şahıs kayıtları; firma değiştirenlerin geçmişi korunur.`}
        actions={<>
          <ExcelMenu sheet="contacts" />
          {can('export.data') && <button className="btn btn-secondary" onClick={exportCsv}><Download size={16} /> CSV</button>}
          {can('cards.manage') && <Link to="/cards" className="btn btn-secondary"><IdCard size={16} /> Kartvizitler</Link>}
          {can('contacts.manage') && missing > 0 && (
            <button className="btn btn-secondary" title="Müşteri ve potansiyel müşteri kayıtlarındaki yetkili kişileri Kişiler'e ekler; aynı kişi tekrar oluşturulmaz."
              onClick={() => { const r = actions.syncCompanyContacts(); toast(`${r.created} yetkili kişilere eklendi${r.linked ? `, ${r.linked} kişi firmasına bağlandı` : ''}.`); }}>
              <Building2 size={16} /> Firma yetkililerini aktar ({missing})
            </button>
          )}
          {can('contacts.manage') && <button className="btn btn-primary" onClick={() => setModal(true)}><Plus size={16} /> Yeni Kişi</button>}
        </>} />
      <div className="card">
        <div className={cx('filters filters--collapsible', filtersOpen && 'open')}>
          <FilterToggle open={filtersOpen} onToggle={() => setFiltersOpen((v) => !v)} count={filterCount} />
          <div className="filters__search"><Search size={15} /><input className="input" placeholder="Ad, firma, telefon, e-posta…" value={f.q} onChange={(e) => set('q', e.target.value)} /></div>
          <select className="select" value={f.kind} onChange={(e) => set('kind', e.target.value)}>
            <option value="">Tüm kişi türleri</option>{Object.entries(CONTACT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="select" value={f.company} onChange={(e) => set('company', e.target.value)}>
            <option value="">Tüm firmalar</option>
            <option value="customer">Müşteri çalışanları</option>
            <option value="lead">Potansiyel müşteri çalışanları</option>
            <option value="moved">Firma değiştirenler</option>
            <option value="none">Firması olmayanlar</option>
          </select>
          <select className="select" value={f.mood} onChange={(e) => set('mood', e.target.value)}>
            <option value="">Tüm tutumlar</option>{MOODS.map((m) => <option key={m.key} value={m.key}>{m.emoji} {m.label}</option>)}
          </select>
          <select className="select" value={f.city} onChange={(e) => set('city', e.target.value)}>
            <option value="">Tüm şehirler</option>{cities.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select className="select" value={f.owner} onChange={(e) => set('owner', e.target.value)}>
            <option value="">Tüm sorumlular</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
        {activeCount > 0 && filterCount > 0 && (
          <div className="filters__active"><Filter size={14} className="muted" />
            <button className="btn btn-ghost btn-sm" onClick={clear}><X size={13} /> Filtreleri temizle</button>
          </div>
        )}
        {filtered.length === 0 ? (
          <EmptyState icon={<ContactIcon size={24} />} title="Kişi bulunamadı" text="Filtreleri değiştirin veya yeni kişi ekleyin." />
        ) : (
          <>
            <div className="table-wrap">
              <table ref={cardRef} className="table table--cards">
                <thead><tr>
                  <SortTh k="name" sort={sort} toggle={toggle}>Kişi</SortTh>
                  <SortTh k="company" sort={sort} toggle={toggle}>Firma</SortTh>
                  <th>Telefon</th><th>E-posta</th><th>Tür</th><th>Tutum</th>
                </tr></thead>
                <tbody>
                  {pg.slice.map((c) => {
                    const cur = currentJob(c);
                    return (
                      <tr key={c.id} className="clickable" onClick={() => navigate(`/contacts/${c.id}`)}>
                        <td><div className="row"><Avatar name={fullName(c)} size="sm" /><div><div className="strong">{fullName(c)}</div><div className="subtle">{cur?.title ?? c.city ?? ''}</div></div></div></td>
                        <td><CompanyLink e={cur} />{c.employments.some((e) => !e.current) && <div className="subtle" title="Firma geçmişi var"><History size={11} style={{ verticalAlign: -1 }} /> {c.employments.filter((e) => !e.current).length} eski firma</div>}</td>
                        <td className="nowrap">{c.phone ? <span className="row gap-sm"><a href={`tel:${c.phone.replace(/\s/g, '')}`} onClick={(e) => e.stopPropagation()}>{c.phone}</a><WhatsAppButton phone={c.phone} /></span> : <span className="subtle">—</span>}</td>
                        <td>{c.email ? <a href={`mailto:${c.email}`} onClick={(e) => e.stopPropagation()}>{c.email}</a> : <span className="subtle">—</span>}</td>
                        <td><Badge>{CONTACT_KINDS[c.kind]}</Badge></td>
                        <td>{c.mood ? <MoodBadge mood={c.mood} withLabel /> : <span className="subtle">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination {...pg} />
          </>
        )}
      </div>
      <ContactModal open={modal} onClose={() => setModal(false)} onSaved={(c) => navigate(`/contacts/${c.id}`)} />
    </>
  );
}

function CardImage({ fileId }: { fileId: string }) {
  const [u, setU] = useState<string | null>(null);
  useEffect(() => { void blobUrl(fileId).then(setU); }, [fileId]);
  return u ? <a href={u} target="_blank" rel="noreferrer"><img src={u} alt="Kartvizit" className="card-image" /></a> : null;
}

export function ContactDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const confirm = useConfirm();
  const toast = useToast();
  const c = useDb((d) => d.contacts.find((x) => x.id === id));
  const card = useDb((d) => (c?.cardId ? d.cards.find((k) => k.id === c.cardId) : undefined));
  const owner = useDb((d) => d.users.find((u) => u.id === c?.ownerId));
  const [edit, setEdit] = useState(false);
  const [move, setMove] = useState<Contact | null>(null);
  const [tab, setTab] = useState<'history' | 'calendar' | 'jobs' | 'files'>('history');
  if (!c) return <div className="card"><EmptyState title="Kişi bulunamadı" action={<Link to="/contacts" className="btn btn-secondary">Listeye dön</Link>} /></div>;
  const cur = currentJob(c);
  const history = [...c.employments].sort((a, b) => Number(b.current) - Number(a.current) || (b.endDate ?? '').localeCompare(a.endDate ?? ''));
  const canEdit = can('contacts.manage');
  const remove = async () => {
    if (await confirm({ title: 'Kişi silinsin mi?', message: `“${fullName(c)}” ve kişiye ait dosyalar kalıcı olarak silinecek.`, confirmText: 'Sil', danger: true })) {
      actions.deleteContact(c.id); toast('Kişi silindi.'); navigate(listHref('/contacts'));
    }
  };

  return (
    <>
      <PageHeader back={{ to: listHref('/contacts'), label: 'Kişiler' }} crumbs={<><Link to={listHref('/contacts')}>Kişiler</Link> / <span>{fullName(c)}</span></>} title="" />
      <div className="card" style={{ marginTop: -18, marginBottom: 20 }}>
        <div className="profile">
          <Avatar name={fullName(c)} size="lg" />
          <div className="profile__main">
            <div className="profile__name">{fullName(c)} <MoodBadge mood={c.mood} withLabel /> <Badge>{CONTACT_KINDS[c.kind]}</Badge>{c.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>
            <div className="profile__meta">
              {cur && <span><Building2 size={14} /> <CompanyLink e={cur} />{cur.title ? ` · ${cur.title}` : ''}</span>}
              {c.email && <span><Mail size={14} /> <a href={`mailto:${c.email}`}>{c.email}</a></span>}
              {c.phone && <span><Phone size={14} /> <a href={`tel:${c.phone.replace(/\s/g, '')}`}>{c.phone}</a></span>}
              {c.phone2 && <span><Phone size={14} /> <a href={`tel:${c.phone2.replace(/\s/g, '')}`}>{c.phone2}</a></span>}
              {(c.city || c.district) && <span><MapPin size={14} /> {[c.city, c.district].filter(Boolean).join(' / ')}</span>}
              {c.birthday && <span><Cake size={14} /> {fmtDate(c.birthday)}</span>}
            </div>
            <SocialButtons social={c.social} />
          </div>
          <ContactActions phone={c.phone} email={c.email} />
          <div className="row wrap profile__actions">
            {can('messages.send') && c.email && cur?.entityType && cur.entityId && <button className="btn btn-secondary" onClick={() => navigate('/messages?tab=compose', { state: { audience: cur.entityType === 'customer' ? 'customers' : 'leads', ids: [cur.entityId] } })}><Send size={15} /> Firmasına bilgilendirme</button>}
            {canEdit && <button className="btn btn-secondary profile__primary" onClick={() => setMove(c)}><ArrowRightLeft size={15} /> Firma değiştir</button>}
            {canEdit && <button className="btn btn-secondary" onClick={() => setEdit(true)}><Pencil size={15} /> Düzenle</button>}
            {canEdit && <button className="btn btn-danger-ghost profile__delete" onClick={remove} aria-label="Kişiyi sil" title="Sil"><Trash2 size={15} /></button>}
          </div>
        </div>
      </div>

      <div className="grid grid-main">
        <div>
          <div className="tabs">
            {([['history', 'Firma Geçmişi', c.employments.length], ['calendar', 'Takvim', undefined], ['jobs', 'Firmanın İşleri', undefined], ['files', 'Dosyalar', undefined]] as const).map(([k, l, n]) => (
              <button key={k} className={cx('tab', tab === k && 'active')} onClick={() => setTab(k)}>{l}{n !== undefined && <span className="count">{n}</span>}</button>
            ))}
          </div>
          {tab === 'history' && (
            <div className="card">
              {history.length === 0 ? <EmptyState icon={<Briefcase size={22} />} title="Firma bilgisi yok" text="Kişiyi bir firmaya bağlamak için “Firma değiştir”i kullanın." /> : (
                <div className="timeline">
                  {history.map((e) => (
                    <div key={e.id} className={cx('timeline__item', e.current && 'is-current')}>
                      <span className="timeline__dot" />
                      <div>
                        <div className="strong"><CompanyLink e={e} /> {e.current ? <Badge tone="success">Şu anki firma</Badge> : <Badge>Eski firma</Badge>}</div>
                        <div className="subtle">{e.title || 'Ünvan belirtilmedi'}{e.entityType ? ` · ${e.entityType === 'customer' ? 'Müşteri' : 'Potansiyel müşteri'}` : ''}</div>
                        <div className="subtle">{e.startDate ? fmtDate(e.startDate) : '…'} – {e.current ? 'devam ediyor' : e.endDate ? fmtDate(e.endDate) : '…'}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {tab === 'calendar' && <RelatedEvents related={{ type: 'contact', id: c.id }} />}
          {tab === 'jobs' && (cur?.entityType && cur.entityId ? <RelatedJobs related={{ type: cur.entityType, id: cur.entityId }} /> : <div className="card"><EmptyState title="Firma bağlantısı yok" text="İşler firmalar üzerinden izlenir; kişiyi bir müşteriye veya adaya bağlayın." /></div>)}
          {tab === 'files' && <FileManager owner={{ type: 'contact', id: c.id }} description="Kişiye ait belgeler, kartvizit ve fotoğraflar." />}
        </div>
        <div className="stack">
          <div className="card">
            <div className="card__head"><h3>Bilgiler</h3></div>
            <div className="card__body">
              <dl className="dl">
                <dt>Sorumlu</dt><dd>{owner?.name ?? '—'}</dd>
                <dt>Adres</dt><dd>{c.address || '—'}</dd>
                <dt>Kayıt</dt><dd>{fmtDate(c.createdAt)}</dd>
                <dt>Toplu e-posta</dt><dd>{c.emailOptOut ? 'İstemiyor' : 'Alabilir'}</dd>
                {c.notes && <><dt>Notlar</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{c.notes}</dd></>}
              </dl>
            </div>
          </div>
          {card && card.fileIds.length > 0 && (
            <div className="card"><div className="card__head"><h3>Kartvizit</h3><Link to="/cards" className="btn btn-ghost btn-sm">Tümü</Link></div>
              <div className="card__body stack">{card.fileIds.map((fid) => <CardImage key={fid} fileId={fid} />)}</div></div>
          )}
        </div>
      </div>
      <ContactModal open={edit} contact={c} onClose={() => setEdit(false)} />
      <ChangeEmployerModal contact={move} onClose={() => setMove(null)} />
    </>
  );
}
