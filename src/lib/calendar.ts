// Takvim öğeleri (etkinlik, görev, ödeme, iş, aktivite) ve hatırlatma hesapları.
import type { CalendarEvent, Database, EntityRef, Task } from '@/data/types';
import { EVENT_KINDS } from './constants';
import { fmtMoney } from './utils';

export type Layer = 'events' | 'tasks' | 'payments' | 'jobs' | 'activities';
export const LAYERS: { key: Layer; label: string; color: string }[] = [
  { key: 'events', label: 'Etkinlikler', color: '#4f46e5' },
  { key: 'tasks', label: 'Görevler', color: '#0ea5e9' },
  { key: 'jobs', label: 'İş teslimleri', color: '#9333ea' },
  { key: 'payments', label: 'Ödeme vadeleri', color: '#d97706' },
  { key: 'activities', label: 'Yapılan aktiviteler', color: '#64748b' },
];

export interface CalItem {
  key: string;
  layer: Layer;
  date: string;
  time?: string;
  title: string;
  sub?: string;
  color: string;
  done?: boolean;
  userIds: string[];
  to?: string;
  event?: CalendarEvent;
  task?: Task;
  related?: EntityRef;
}

const ACT_LABEL: Record<string, string> = { call: 'Arama', meeting: 'Toplantı', email: 'E-posta', note: 'Not', system: 'Sistem' };

/** Tarih aralığındaki takvim öğeleri. `userId` verilirse yalnızca o kişiyi ilgilendirenler. */
export function calendarItems(db: Database, from: string, to: string, layers: Layer[], userId?: string): CalItem[] {
  const out: CalItem[] = [];
  const inRange = (d: string) => d >= from && d <= to;
  const cust = new Map(db.customers.map((c) => [c.id, c.companyName]));
  const lead = new Map(db.leads.map((l) => [l.id, l.companyName]));
  const name = (t?: string, id?: string) => (t === 'customer' ? cust.get(id ?? '') : t === 'lead' ? lead.get(id ?? '') : undefined);
  const mine = (ids: string[]) => !userId || ids.includes(userId);

  if (layers.includes('events')) for (const e of db.events) {
    if (!inRange(e.date) || !mine(e.userIds)) continue;
    out.push({ key: e.id, layer: 'events', date: e.date, time: e.time, title: e.title, sub: EVENT_KINDS[e.kind].label + (e.location ? ` · ${e.location}` : ''), color: EVENT_KINDS[e.kind].color, done: e.done, userIds: e.userIds, event: e, related: e.related });
  }
  if (layers.includes('tasks')) for (const t of db.tasks) {
    if (!inRange(t.dueDate) || !mine([t.assigneeId])) continue;
    out.push({ key: t.id, layer: 'tasks', date: t.dueDate, time: t.remindAt?.slice(11, 16), title: t.title, sub: `Görev${name(t.relatedType, t.relatedId) ? ` · ${name(t.relatedType, t.relatedId)}` : ''}`, color: '#0ea5e9', done: t.done, userIds: [t.assigneeId], task: t, to: t.relatedId ? `/${t.relatedType === 'customer' ? 'customers' : 'leads'}/${t.relatedId}` : '/tasks' });
  }
  if (layers.includes('jobs')) for (const j of db.jobs) {
    const members = [j.ownerId, ...j.memberIds];
    if (j.dueDate && inRange(j.dueDate) && mine(members)) out.push({ key: j.id, layer: 'jobs', date: j.dueDate, title: `${j.code} · ${j.title}`, sub: `İş teslimi · ${j.type}`, color: '#9333ea', done: j.status === 'done', userIds: members, to: `/jobs/${j.id}` });
    for (const s of j.steps) if (s.dueDate && inRange(s.dueDate) && mine([s.assigneeId ?? j.ownerId])) {
      out.push({ key: `${j.id}:${s.id}`, layer: 'jobs', date: s.dueDate, title: s.title, sub: `İş adımı · ${j.code}`, color: '#a855f7', done: s.done, userIds: [s.assigneeId ?? j.ownerId], to: `/jobs/${j.id}` });
    }
  }
  if (layers.includes('payments') && !userId) for (const p of db.payments) {
    if (!inRange(p.dueDate) || p.status === 'cancelled') continue;
    out.push({ key: p.id, layer: 'payments', date: p.dueDate, title: `${cust.get(p.customerId) ?? ''} · ${fmtMoney(p.amount)}`, sub: `Ödeme vadesi · ${p.periodLabel}`, color: '#d97706', done: p.status === 'paid', userIds: [], to: `/customers/${p.customerId}` });
  }
  if (layers.includes('activities')) for (const a of db.activities) {
    if (a.type === 'system') continue;
    const d = a.createdAt.slice(0, 10);
    if (!inRange(d) || !mine([a.userId])) continue;
    out.push({ key: a.id, layer: 'activities', date: d, time: new Date(a.createdAt).toTimeString().slice(0, 5), title: `${ACT_LABEL[a.type] ?? 'Aktivite'} · ${name(a.entityType, a.entityId) ?? ''}`, sub: a.content.slice(0, 90), color: '#64748b', done: true, userIds: [a.userId], to: `/${a.entityType === 'customer' ? 'customers' : 'leads'}/${a.entityId}` });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '00:00').localeCompare(b.time ?? '00:00'));
}

// ---------------- Hatırlatma ----------------
export interface Reminder {
  key: string;
  kind: 'event' | 'task';
  id: string;
  title: string;
  when: Date;
  sub: string;
  to: string;
}

const at = (date: string, time?: string) => new Date(`${date}T${time ?? '09:00'}:00`);

/** Zamanı gelmiş (ve 1 günden eski olmayan) hatırlatmalar. */
export function dueReminders(db: Database, userId: string, now = new Date()): Reminder[] {
  const out: Reminder[] = [];
  const limit = now.getTime() - 24 * 3600 * 1000;
  for (const e of db.events) {
    if (e.done || e.remindBefore === undefined || !e.userIds.includes(userId) || e.remindedFor?.includes(userId)) continue;
    const start = at(e.date, e.time);
    const fire = new Date(start.getTime() - e.remindBefore * 60000);
    if (fire <= now && start.getTime() >= limit) {
      out.push({ key: `event:${e.id}`, kind: 'event', id: e.id, title: e.title, when: start, sub: `${EVENT_KINDS[e.kind].label}${e.time ? ` · ${e.time}` : ' · tüm gün'}${e.location ? ` · ${e.location}` : ''}`, to: `/calendar?date=${e.date}` });
    }
  }
  for (const t of db.tasks) {
    if (t.done || !t.remindAt || t.assigneeId !== userId) continue;
    const fire = new Date(`${t.remindAt}:00`);
    if (fire <= now && fire.getTime() >= limit) out.push({ key: `task:${t.id}`, kind: 'task', id: t.id, title: t.title, when: fire, sub: `Görev · ${t.remindAt.slice(11, 16)}`, to: '/tasks' });
  }
  return out.sort((a, b) => a.when.getTime() - b.when.getTime());
}

/** Önümüzdeki günlerde kurulmuş hatırlatmalar (bilgi amaçlı liste). */
export function upcomingReminders(db: Database, userId: string, days = 14, now = new Date()): Reminder[] {
  const end = now.getTime() + days * 86400000;
  const out: Reminder[] = [];
  for (const e of db.events) {
    if (e.done || e.remindBefore === undefined || !e.userIds.includes(userId)) continue;
    const start = at(e.date, e.time);
    const fire = new Date(start.getTime() - e.remindBefore * 60000);
    if (fire.getTime() > now.getTime() && fire.getTime() <= end) out.push({ key: `event:${e.id}`, kind: 'event', id: e.id, title: e.title, when: fire, sub: `${EVENT_KINDS[e.kind].label} · etkinlik ${e.date.split('-').reverse().join('.')} ${e.time ?? ''}`, to: `/calendar?date=${e.date}` });
  }
  for (const t of db.tasks) {
    if (t.done || !t.remindAt || t.assigneeId !== userId) continue;
    const fire = new Date(`${t.remindAt}:00`);
    if (fire.getTime() > now.getTime() && fire.getTime() <= end) out.push({ key: `task:${t.id}`, kind: 'task', id: t.id, title: t.title, when: fire, sub: 'Görev hatırlatması', to: '/tasks' });
  }
  return out.sort((a, b) => a.when.getTime() - b.when.getTime());
}
