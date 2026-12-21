// Takvim & Hatırlatıcılar: ekibin tüm etkinlik, görev, iş teslimi ve aktiviteleri.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BellRing, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, List, Rows3 } from 'lucide-react';
import { actions, getDb, useDb, usePermissions } from '@/data/store';
import type { CalendarEvent } from '@/data/types';
import { calendarItems, LAYERS, upcomingReminders, type CalItem, type Layer } from '@/lib/calendar';
import { addDays, cx, fmtDate, parseDate, toISODate, today } from '@/lib/utils';
import { Avatar, ChipSelect, EmptyState, PageHeader, Segmented, useToast } from '@/components/ui';
import { EventModal } from '@/components/EventModal';
import { EntityLink } from '@/components/Extras';
import { notificationPermission, requestNotifications } from '@/components/Reminders';
import { ExcelMenu } from '@/components/ExcelMenu';

type View = 'month' | 'week' | 'agenda' | 'reminders';
const WEEKDAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const monthName = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' });
const dayName = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
const LAYER_KEY = 'gumruk-crm-cal-layers';

const startOfWeek = (d: string) => { const x = parseDate(d); const wd = (x.getDay() + 6) % 7; return addDays(d, -wd); };
const startOfMonth = (d: string) => `${d.slice(0, 7)}-01`;
const addMonthsTo = (d: string, n: number) => { const x = parseDate(startOfMonth(d)); x.setMonth(x.getMonth() + n); return toISODate(x); };

export default function CalendarPage() {
  const { user, can } = usePermissions();
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const isMobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches;
  const [view, setView] = useState<View>(() => (params.get('view') as View) || (isMobile ? 'agenda' : 'month'));
  const [cursor, setCursor] = useState(params.get('date') || today());
  const [who, setWho] = useState<string>(params.get('who') ?? 'me');
  const [layers, setLayers] = useState<Layer[]>(() => {
    try { const s = localStorage.getItem(LAYER_KEY); if (s) return JSON.parse(s); } catch { /* */ }
    return ['events', 'tasks', 'jobs'];
  });
  useEffect(() => { try { localStorage.setItem(LAYER_KEY, JSON.stringify(layers)); } catch { /* */ } }, [layers]);
  useEffect(() => { const p = new URLSearchParams(); p.set('view', view); p.set('date', cursor); if (who !== 'me') p.set('who', who); setParams(p, { replace: true }); }, [view, cursor, who]); // eslint-disable-line react-hooks/exhaustive-deps
  const [modal, setModal] = useState<{ open: boolean; ev?: CalendarEvent | null; date?: string }>({ open: false });

  const users = useDb((d) => d.users.filter((u) => u.active));
  const version = useDb((d) => [d.events, d.tasks, d.jobs, d.payments, d.activities]);
  const T = today();

  const range = useMemo(() => {
    if (view === 'week') { const s = startOfWeek(cursor); return { from: s, to: addDays(s, 6) }; }
    if (view === 'agenda') return { from: cursor, to: addDays(cursor, 30) };
    const s = startOfWeek(startOfMonth(cursor)); return { from: s, to: addDays(s, 41) };
  }, [view, cursor]);
  const userFilter = who === 'all' ? undefined : who === 'me' ? user?.id : who;
  const allowed = layers.filter((l) => l !== 'payments' || can('payments.view'));
  const items = useMemo(() => calendarItems(getDb(), range.from, range.to, allowed, userFilter), [version, range.from, range.to, allowed.join(), userFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const byDay = useMemo(() => { const m = new Map<string, CalItem[]>(); items.forEach((i) => m.set(i.date, [...(m.get(i.date) ?? []), i])); return m; }, [items]);

  const open = (i: CalItem) => {
    if (i.event) setModal({ open: true, ev: i.event });
    else if (i.to) navigate(i.to);
  };
  const newAt = (date: string) => can('calendar.manage') && setModal({ open: true, ev: null, date });
  const move = (n: number) => setCursor((c) => (view === 'month' ? addMonthsTo(c, n) : view === 'week' ? addDays(c, 7 * n) : addDays(c, 30 * n)));
  const title = view === 'month' ? monthName.format(parseDate(startOfMonth(cursor))) : view === 'week' ? `${fmtDate(range.from)} – ${fmtDate(range.to)}` : view === 'agenda' ? `${fmtDate(range.from)} itibarıyla 30 gün` : 'Hatırlatıcılar';

  const pill = (i: CalItem, compact = false) => (
    <button key={i.key} className={cx('cal-pill', i.done && 'done', compact && 'compact')} style={{ ['--c' as string]: i.color }} onClick={(e) => { e.stopPropagation(); open(i); }} title={`${i.title}${i.sub ? ` · ${i.sub}` : ''}`}>
      {i.time && <span className="cal-pill__time">{i.time}</span>}<span className="cal-pill__title">{i.title}</span>
    </button>
  );

  return (
    <>
      <PageHeader title="Takvim & Hatırlatıcılar" description="Ekibin toplantı, ziyaret, arama, görev ve iş teslim tarihleri tek yerde. Hatırlatma kurulan kayıtlar zamanı gelince ekranda uyarı verir."
        actions={<>
          <ExcelMenu sheet="events" />
          {notificationPermission() !== 'granted' && notificationPermission() !== 'unsupported' && (
            <button className="btn btn-secondary" onClick={async () => toast((await requestNotifications()) ? 'Bildirimler açıldı.' : 'Tarayıcı bildirim izni verilmedi.', 'info')}><BellRing size={16} /> Bildirimleri aç</button>
          )}
          {can('calendar.manage') && <button className="btn btn-primary" onClick={() => newAt(cursor < T ? T : cursor)}><CalendarPlus size={16} /> Yeni etkinlik</button>}
        </>} />
      <div className="card">
        <div className="cal-toolbar">
          <div className="row gap-sm">
            <button className="btn btn-secondary btn-icon" onClick={() => move(-1)} aria-label="Önceki"><ChevronLeft size={16} /></button>
            <button className="btn btn-secondary" onClick={() => setCursor(T)}>Bugün</button>
            <button className="btn btn-secondary btn-icon" onClick={() => move(1)} aria-label="Sonraki"><ChevronRight size={16} /></button>
            <h3 className="cal-title">{title}</h3>
          </div>
          <div className="row gap-sm wrap">
            <select className="select" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Kimin takvimi">
              <option value="me">Benim takvimim</option>
              <option value="all">Tüm ekip</option>
              {users.filter((u) => u.id !== user?.id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <Segmented value={view} onChange={setView} options={[
              { value: 'month', label: <><CalendarDays size={14} /> Ay</> }, { value: 'week', label: <><Rows3 size={14} /> Hafta</> },
              { value: 'agenda', label: <><List size={14} /> Ajanda</> }, { value: 'reminders', label: <><BellRing size={14} /> Hatırlatıcılar</> },
            ]} />
          </div>
        </div>
        {view !== 'reminders' && (
          <div className="cal-layers">
            <ChipSelect value={layers} onChange={setLayers} options={LAYERS.filter((l) => l.key !== 'payments' || can('payments.view')).map((l) => ({ value: l.key, label: <><span className="dot" style={{ background: l.color }} /> {l.label}</> }))} />
            {who !== 'all' && layers.includes('payments') && <span className="subtle">Ödeme vadeleri yalnızca “Tüm ekip” görünümünde listelenir.</span>}
          </div>
        )}

        {view === 'month' && (
          <div className="cal-month">
            {WEEKDAYS.map((w) => <div key={w} className="cal-month__wd">{w}</div>)}
            {Array.from({ length: 42 }, (_, i) => addDays(range.from, i)).map((d) => {
              const list = byDay.get(d) ?? [];
              const other = d.slice(0, 7) !== cursor.slice(0, 7);
              return (
                <div key={d} className={cx('cal-day', other && 'other', d === T && 'today')} onClick={() => newAt(d)}>
                  <div className="cal-day__num">{Number(d.slice(8))}</div>
                  {list.slice(0, 3).map((i) => pill(i, true))}
                  {list.length > 3 && <button className="cal-more" onClick={(e) => { e.stopPropagation(); setCursor(d); setView('agenda'); }}>+{list.length - 3} daha</button>}
                </div>
              );
            })}
          </div>
        )}

        {view === 'week' && (
          <div className="cal-week">
            {Array.from({ length: 7 }, (_, i) => addDays(range.from, i)).map((d, i) => (
              <div key={d} className={cx('cal-week__col', d === T && 'today')} onClick={() => newAt(d)}>
                <div className="cal-week__head"><span>{WEEKDAYS[i]}</span><b>{Number(d.slice(8))}</b></div>
                {(byDay.get(d) ?? []).map((i2) => pill(i2))}
              </div>
            ))}
          </div>
        )}

        {view === 'agenda' && (
          items.length === 0 ? <EmptyState icon={<CalendarDays size={22} />} title="Bu aralıkta kayıt yok" text="Katmanları veya kişi filtresini değiştirin." /> : (
            <div className="agenda">
              {[...byDay.entries()].map(([d, list]) => (
                <div key={d} className="agenda__day">
                  <div className={cx('agenda__date', d === T && 'today')}>{d === T ? 'Bugün · ' : d === addDays(T, 1) ? 'Yarın · ' : ''}{dayName.format(parseDate(d))}</div>
                  {list.map((i) => (
                    <div key={i.key} className={cx('agenda__item', i.done && 'done')} onClick={() => open(i)}>
                      <span className="agenda__time">{i.time ?? 'Tüm gün'}</span>
                      <span className="event-dot" style={{ background: i.color }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="strong ellipsis">{i.title}</div>
                        <div className="subtle ellipsis">{i.sub}</div>
                        {i.related && <div style={{ marginTop: 2 }}><EntityLink refValue={i.related} showType /></div>}
                      </div>
                      <div className="avatar-stack">{i.userIds.slice(0, 3).map((id) => { const u = users.find((x) => x.id === id); return u ? <Avatar key={id} name={u.name} size="sm" /> : null; })}</div>
                      {i.event && can('calendar.manage') && <input type="checkbox" className="agenda__check" checked={!!i.done} title="Tamamlandı" onClick={(e) => e.stopPropagation()} onChange={() => actions.toggleEvent(i.event!.id)} />}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )
        )}

        {view === 'reminders' && <RemindersList userId={userFilter ?? user?.id ?? ''} />}
      </div>
      <EventModal open={modal.open} event={modal.ev} onClose={() => setModal({ open: false })} defaults={modal.date ? { date: modal.date } : undefined} />
    </>
  );
}

function RemindersList({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const version = useDb((d) => [d.events, d.tasks]);
  const list = useMemo(() => upcomingReminders(getDb(), userId, 30), [version, userId]); // eslint-disable-line react-hooks/exhaustive-deps
  const fmt = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  if (!list.length) return <EmptyState icon={<BellRing size={22} />} title="Kurulu hatırlatma yok" text="Etkinliklerde “Hatırlatma”, görevlerde “Hatırlatma saati” seçerek uyarı kurabilirsiniz." />;
  return (
    <div>
      <div className="callout" style={{ margin: 16 }}>Önümüzdeki 30 gün içinde size gelecek hatırlatmalar. Zamanı gelince ekranın köşesinde uyarı çıkar; tarayıcı bildirimleri açıksa panel arka plandayken de bildirim gelir.</div>
      {list.map((r) => (
        <div key={r.key} className="list-item clickable" onClick={() => navigate(r.to)}>
          <BellRing size={17} color="var(--warning)" />
          <div className="list-item__main"><div className="list-item__title">{r.title}</div><div className="list-item__sub">{r.sub}</div></div>
          <div className="right subtle nowrap">{fmt.format(r.when)}</div>
        </div>
      ))}
    </div>
  );
}
