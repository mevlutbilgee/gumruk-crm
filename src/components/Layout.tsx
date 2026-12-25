import { useEffect, useMemo, useRef, useState } from 'react';
import { loadRegistry } from '@/lib/certRegistry';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Award, BarChart3, Bell, Briefcase, Building2, CalendarClock, CalendarDays, CheckSquare, ChevronDown, Contact as ContactIcon, FileSignature, FileText,
  IdCard, LayoutDashboard, LogOut, Map as MapIcon, Menu, Moon, NotebookPen, Package, Scale, Search, Send, Settings, Ship, Sun, Target, UserCog, Users, Wallet,
} from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import { DATA_MODE } from '@/data/supabase';
import { addDays, cx, fmtMoney, matches, relativeDays, today } from '@/lib/utils';
import type { Permission } from '@/data/types';
import { Avatar, useToast } from './ui';
import ReminderWatcher from './Reminders';

function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try { return (localStorage.getItem('gumruk-crm-theme') as 'light' | 'dark') || 'light'; } catch { return 'light'; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('gumruk-crm-theme', theme); } catch { /* */ }
  }, [theme]);
  return [theme, () => setTheme((t) => (t === 'light' ? 'dark' : 'light'))] as const;
}

function useOutside<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open, close]);
  return ref;
}

export default function Layout() {
  const { user, can } = usePermissions();
  const [theme, toggleTheme] = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setMobileOpen(false), [loc.pathname]);
  const toast = useToast();
  useEffect(() => {
    const full = () => toast('Tarayıcının depolama alanı doldu; son değişiklik kalıcı kaydedilemedi. Ayarlar → Veri bölümünden yedek alın.', 'error');
    window.addEventListener('crm-storage-full', full);
    return () => window.removeEventListener('crm-storage-full', full);
  }, [toast]);
  useEffect(() => {
    // Mobil menü açıkken arka plan kaymasın
    document.body.style.overflow = mobileOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [mobileOpen]);
  useEffect(() => { actions.runScheduler(); }, []);
  // Sertifika listeleri VKN sorgusu için hazır olsun
  useEffect(() => { void loadRegistry().catch(() => undefined); }, []);

  const T = today();
  const overdueCount = useDb((d) => d.payments.filter((p) => p.status === 'pending' && p.dueDate < T).length);
  const openTasks = useDb((d) => d.tasks.filter((t) => !t.done && t.assigneeId === user?.id).length);
  const leadCount = useDb((d) => d.leads.filter((l) => !['won', 'lost'].includes(l.stage)).length);
  const todayEvents = useDb((d) => d.events.filter((e) => e.date === T && !e.done && e.userIds.includes(user?.id ?? '')).length);
  const myJobSteps = useDb((d) => d.jobs.filter((j) => !['done', 'cancelled'].includes(j.status)).reduce((a, j) => a + j.steps.filter((s) => !s.done && s.assigneeId === user?.id).length, 0));

  const nav: { to: string; label: string; icon: JSX.Element; perm: Permission; count?: number; alert?: boolean }[][] = [
    [
      { to: '/', label: 'Gösterge Paneli', icon: <LayoutDashboard size={18} />, perm: 'dashboard.view' },
      { to: '/customers', label: 'Müşteriler', icon: <Building2 size={18} />, perm: 'customers.view' },
      { to: '/leads', label: 'Potansiyel Müşteriler', icon: <Target size={18} />, perm: 'leads.view', count: leadCount },
      { to: '/contacts', label: 'Kişiler', icon: <ContactIcon size={18} />, perm: 'contacts.view' },
      { to: '/calendar', label: 'Takvim', icon: <CalendarDays size={18} />, perm: 'calendar.view', count: todayEvents || undefined },
      { to: '/tasks', label: 'Yapılacaklar', icon: <CheckSquare size={18} />, perm: 'tasks.view', count: openTasks || undefined },
      { to: '/jobs', label: 'İş Takibi', icon: <Briefcase size={18} />, perm: 'jobs.view', count: myJobSteps || undefined },
      { to: '/documents', label: 'Teklif & Sözleşme', icon: <FileSignature size={18} />, perm: 'documents.view' },
    ],
    [
      { to: '/messages', label: 'Toplu E-posta', icon: <Send size={18} />, perm: 'messages.send' },
      { to: '/route', label: 'Harita & Rota', icon: <MapIcon size={18} />, perm: 'routes.view' },
      { to: '/cards', label: 'Kartvizitler', icon: <IdCard size={18} />, perm: 'cards.manage' },
    ],
    [
      { to: '/finance', label: 'Cari Bakiye', icon: <Scale size={18} />, perm: 'balance.view' },
      { to: '/finance/invoices', label: 'Faturalar', icon: <FileText size={18} />, perm: 'invoices.view' },
      { to: '/finance/receipts', label: 'Tahsilatlar', icon: <Wallet size={18} />, perm: 'receipts.view' },
      { to: '/payments', label: 'Ödeme Planı', icon: <CalendarClock size={18} />, perm: 'payments.view', count: overdueCount, alert: overdueCount > 0 },
    ],
    [
      { to: '/packages', label: 'Hizmet Paketleri', icon: <Package size={18} />, perm: 'packages.view' },
      { to: '/certificates', label: 'Sertifikalar', icon: <Award size={18} />, perm: 'certificates.view' },
      { to: '/notes', label: 'Çalışma Notları', icon: <NotebookPen size={18} />, perm: 'notes.view' },
      { to: '/reports', label: 'Raporlar', icon: <BarChart3 size={18} />, perm: 'reports.view' },
    ],
    [
      { to: '/users', label: 'Kullanıcılar', icon: <Users size={18} />, perm: 'users.manage' },
      { to: '/settings', label: 'Ayarlar', icon: <Settings size={18} />, perm: 'settings.manage' },
    ],
  ];
  const sections = ['Ana Menü', 'Saha & İletişim', 'Finans', 'Hizmetler & Analiz', 'Yönetim'];

  return (
    <div className="app">
      <aside className={cx('sidebar', mobileOpen && 'open')}>
        <div className="sidebar__brand">
          <div className="sidebar__logo"><Ship size={18} /></div>
          <div>
            <div className="sidebar__name">GümrükCRM</div>
            <div className="sidebar__tag">Müşteri Yönetim Paneli</div>
          </div>
        </div>
        <nav className="sidebar__nav">
          {nav.map((group, gi) => {
            const items = group.filter((i) => can(i.perm));
            if (!items.length) return null;
            return (
              <div key={gi}>
                <div className="sidebar__section">{sections[gi]}</div>
                {items.map((i) => (
                  <NavLink key={i.to} to={i.to} end={i.to === '/' || i.to === '/finance'} className={({ isActive }) => cx('navlink', isActive && 'active')}>
                    {i.icon}<span>{i.label}</span>
                    {!!i.count && <span className={cx('navlink__count', i.alert && 'navlink__count--alert')}>{i.count}</span>}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="sidebar__foot">
          <div className="sidebar__mode">
            <span className="dot" style={{ background: DATA_MODE === 'mock' ? '#f59e0b' : '#22c55e' }} />
            <span>{DATA_MODE === 'mock' ? 'Demo modu · yerel veri' : 'Supabase bağlı'}</span>
          </div>
        </div>
      </aside>
      <div className={cx('overlay', mobileOpen && 'open')} onClick={() => setMobileOpen(false)} />

      <div className="main">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon burger" onClick={() => setMobileOpen(true)} aria-label="Menü"><Menu size={20} /></button>
          <GlobalSearch />
          <div className="topbar__actions">
            <button className="btn btn-ghost btn-icon" onClick={toggleTheme} title="Tema değiştir">
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <NotificationBell />
            <UserMenu />
          </div>
        </header>
        <main className="content">
          {user && <Outlet />}
          {user && <ReminderWatcher />}
        </main>
      </div>
    </div>
  );
}

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const ref = useOutside<HTMLDivElement>(open, () => setOpen(false));
  const { can } = usePermissions();
  const customers = useDb((d) => d.customers);
  const leads = useDb((d) => d.leads);
  const contacts = useDb((d) => d.contacts);
  const jobs = useDb((d) => d.jobs);
  const notes = useDb((d) => d.notes);
  const docs = useDb((d) => d.documents);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); inputRef.current?.focus(); setOpen(true); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const results = useMemo(() => {
    if (q.trim().length < 2) return [];
    const c = can('customers.view') ? customers.filter((x) => matches(q, x.companyName, x.contactName, x.email, x.taxNumber, x.city)).slice(0, 6)
      .map((x) => ({ id: x.id, group: 'Müşteriler', title: x.companyName, sub: `${x.contactName} · ${x.city}`, to: `/customers/${x.id}` })) : [];
    const l = can('leads.view') ? leads.filter((x) => matches(q, x.companyName, x.contactName, x.email, x.city)).slice(0, 5)
      .map((x) => ({ id: x.id, group: 'Potansiyel Müşteriler', title: x.companyName, sub: `${x.contactName} · ${x.city}`, to: `/leads/${x.id}` })) : [];
    const p = can('contacts.view') ? contacts.filter((x) => matches(q, x.firstName, x.lastName, `${x.firstName} ${x.lastName}`, x.email, x.phone, ...x.employments.map((e) => e.companyName))).slice(0, 5)
      .map((x) => { const cur = x.employments.find((e) => e.current); return { id: x.id, group: 'Kişiler', title: `${x.firstName} ${x.lastName}`.trim(), sub: cur ? `${cur.title ? cur.title + ' · ' : ''}${cur.companyName}` : x.email ?? '', to: `/contacts/${x.id}` }; }) : [];
    const j = can('jobs.view') ? jobs.filter((x) => matches(q, x.code, x.title, x.type, ...Object.values(x.fields))).slice(0, 4)
      .map((x) => ({ id: x.id, group: 'İşler', title: x.title, sub: `${x.code} · ${x.type}`, to: `/jobs/${x.id}` })) : [];
    const dd = can('documents.view') ? docs.filter((x) => matches(q, x.number, x.title, x.partyName)).slice(0, 4)
      .map((x) => ({ id: x.id, group: 'Teklif & Sözleşme', title: `${x.number} · ${x.title}`, sub: x.partyName, to: `/documents/${x.id}` })) : [];
    const n = can('notes.view') ? notes.filter((x) => matches(q, x.title, x.category, x.body, ...x.tags)).slice(0, 4)
      .map((x) => ({ id: x.id, group: 'Çalışma Notları', title: x.title, sub: x.category, to: `/notes?id=${x.id}` })) : [];
    return [...c, ...l, ...p, ...j, ...dd, ...n];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, customers, leads, contacts, jobs, notes, docs]);

  const go = (to: string) => { navigate(to); setOpen(false); setQ(''); inputRef.current?.blur(); };

  return (
    <div className="topbar__search" ref={ref}>
      <Search size={16} />
      <input ref={inputRef} className="input" placeholder="Firma, kişi, iş, not ara…" value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter' && results[active]) go(results[active].to);
          if (e.key === 'Escape') setOpen(false);
        }} />
      <span className="topbar__kbd">⌘K</span>
      {open && q.trim().length >= 2 && (
        <div className="search-results">
          {results.length === 0 && <div className="subtle" style={{ padding: 12 }}>“{q}” için sonuç bulunamadı.</div>}
          {results.map((r, i) => (
            <div key={r.id}>
              {(i === 0 || results[i - 1].group !== r.group) && <div className="search-results__group">{r.group}</div>}
              <div className={cx('search-results__item', i === active && 'active')} onMouseEnter={() => setActive(i)} onMouseDown={() => go(r.to)}>
                <Avatar name={r.title} size="sm" />
                <div style={{ minWidth: 0 }}>
                  <div className="strong" style={{ fontSize: 13 }}>{r.title}</div>
                  <div className="subtle">{r.sub}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useOutside<HTMLDivElement>(open, () => setOpen(false));
  const navigate = useNavigate();
  const { user, can } = usePermissions();
  const T = today();
  const daysAhead = useDb((d) => d.notification.daysAhead);
  const payments = useDb((d) => d.payments);
  const customers = useDb((d) => d.customers);
  const tasks = useDb((d) => d.tasks);
  const events = useDb((d) => d.events);
  const jobs = useDb((d) => d.jobs);

  const items = useMemo(() => {
    const cust = new Map(customers.map((c) => [c.id, c.companyName]));
    const out: { key: string; tone: string; title: string; sub: string; to: string }[] = [];
    if (can('payments.view')) {
      payments.filter((p) => p.status === 'pending' && p.dueDate < T).slice(0, 5).forEach((p) =>
        out.push({ key: p.id, tone: 'var(--danger)', title: `${cust.get(p.customerId)} · ${fmtMoney(p.amount)}`, sub: `Geciken ödeme · ${relativeDays(p.dueDate)}`, to: `/payments?status=overdue` }));
      payments.filter((p) => p.status === 'pending' && p.dueDate >= T && p.dueDate <= addDays(T, daysAhead))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 6).forEach((p) =>
          out.push({ key: p.id, tone: 'var(--warning)', title: `${cust.get(p.customerId)} · ${fmtMoney(p.amount)}`, sub: `Yaklaşan ödeme · ${relativeDays(p.dueDate)}`, to: `/payments?status=upcoming` }));
    }
    tasks.filter((t) => !t.done && t.assigneeId === user?.id && t.dueDate <= addDays(T, 1)).slice(0, 4).forEach((t) =>
      out.push({ key: t.id, tone: 'var(--primary)', title: t.title, sub: `Görev · ${relativeDays(t.dueDate)}`, to: '/tasks' }));
    events.filter((e) => !e.done && e.userIds.includes(user?.id ?? '') && e.date >= T && e.date <= addDays(T, 1))
      .sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? ''))).slice(0, 5).forEach((e) =>
        out.push({ key: e.id, tone: 'var(--purple, #7c3aed)', title: e.title, sub: `Takvim · ${e.date === T ? 'Bugün' : 'Yarın'}${e.time ? ` ${e.time}` : ''}`, to: `/calendar?view=agenda&date=${e.date}` }));
    jobs.filter((j) => !['done', 'cancelled'].includes(j.status)).forEach((j) => j.steps.filter((s) => !s.done && s.assigneeId === user?.id && s.dueDate && s.dueDate <= addDays(T, 2)).slice(0, 2).forEach((s) =>
      out.push({ key: `${j.id}${s.id}`, tone: 'var(--info)', title: `${j.title}: ${s.title}`, sub: `İş adımı · ${relativeDays(s.dueDate!)}`, to: `/jobs/${j.id}` })));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payments, customers, tasks, events, jobs, user?.id, daysAhead]);

  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className="btn btn-ghost btn-icon icon-btn" onClick={() => setOpen((o) => !o)} aria-label="Bildirimler">
        <Bell size={18} />
        {items.length > 0 && <span className="icon-btn__badge">{items.length}</span>}
      </button>
      {open && (
        <div className="popover popover--wide">
          <div className="row-between" style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>
            <strong>Bildirimler</strong>
            <span className="subtle"><CalendarClock size={12} style={{ verticalAlign: -2 }} /> {daysAhead} gün içinde</span>
          </div>
          <div style={{ maxHeight: 380, overflowY: 'auto', padding: '4px 0' }}>
            {items.length === 0 && <div className="subtle" style={{ padding: 16 }}>Yeni bildirim yok 🎉</div>}
            {items.map((i) => (
              <button key={i.key} className="menu-item" onClick={() => { navigate(i.to); setOpen(false); }}>
                <span className="dot" style={{ background: i.tone }} />
                <span style={{ minWidth: 0 }}>
                  <div className="strong" style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 290 }}>{i.title}</div>
                  <div className="subtle">{i.sub}</div>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { user, can } = usePermissions();
  const [open, setOpen] = useState(false);
  const ref = useOutside<HTMLDivElement>(open, () => setOpen(false));
  const navigate = useNavigate();
  if (!user) return null;
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className="btn btn-ghost" style={{ height: 42, paddingLeft: 6 }} onClick={() => setOpen((o) => !o)}>
        <Avatar name={user.name} />
        <span style={{ textAlign: 'left', lineHeight: 1.2 }} className="hide-sm">
          <div className="strong" style={{ fontSize: 13, color: 'var(--text)' }}>{user.name}</div>
          <div className="subtle" style={{ fontSize: 11.5 }}>{user.role === 'admin' ? 'Yönetici (tam yetki)' : user.title || 'Kullanıcı'}</div>
        </span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="popover" style={{ padding: '6px 0' }}>
          <div style={{ padding: '6px 14px 10px' }}>
            <div className="strong">{user.name}</div>
            <div className="subtle">{user.email}</div>
          </div>
          <div className="menu-sep" />
          {can('users.manage') && <button className="menu-item" onClick={() => { navigate('/users'); setOpen(false); }}><UserCog size={16} /> Kullanıcı yönetimi</button>}
          {can('settings.manage') && <button className="menu-item" onClick={() => { navigate('/settings'); setOpen(false); }}><Settings size={16} /> Ayarlar</button>}
          <button className="menu-item" onClick={() => { actions.logout(); navigate('/login'); }}><LogOut size={16} /> Çıkış yap</button>
        </div>
      )}
    </div>
  );
}
