// Hatırlatma izleyici: zamanı gelen etkinlik/görev hatırlatmalarını ekranda ve
// (izin verildiyse) tarayıcı bildirimi olarak gösterir. Ertelemeler cihazda tutulur.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, Clock, X } from 'lucide-react';
import { actions, getDb, useDb, usePermissions } from '@/data/store';
import { dueReminders, type Reminder } from '@/lib/calendar';

const SNOOZE_KEY = 'gumruk-crm-snooze';
const NOTIFIED_KEY = 'gumruk-crm-notified';
const readMap = (k: string): Record<string, number> => { try { return JSON.parse(localStorage.getItem(k) ?? '{}'); } catch { return {}; } };
const writeMap = (k: string, m: Record<string, number>) => { try { localStorage.setItem(k, JSON.stringify(m)); } catch { /* */ } };

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}
export async function requestNotifications(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  return (await Notification.requestPermission()) === 'granted';
}

export default function ReminderWatcher() {
  const { user } = usePermissions();
  const navigate = useNavigate();
  const version = useDb((d) => [d.events, d.tasks]);
  const [tick, setTick] = useState(0);
  const [items, setItems] = useState<Reminder[]>([]);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 30000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!user) return;
    const snooze = readMap(SNOOZE_KEY);
    const nowMs = Date.now();
    const due = dueReminders(getDb(), user.id).filter((r) => !(snooze[r.key] > nowMs));
    setItems(due);
    // Arka plandaysa tarayıcı bildirimi (her hatırlatma için bir kez)
    if (notificationPermission() === 'granted') {
      const sent = readMap(NOTIFIED_KEY);
      for (const r of due) {
        if (sent[r.key]) continue;
        try { const n = new Notification(r.title, { body: r.sub, tag: r.key }); n.onclick = () => { window.focus(); navigate(r.to); }; } catch { /* */ }
        sent[r.key] = nowMs;
      }
      writeMap(NOTIFIED_KEY, Object.fromEntries(Object.entries(sent).filter(([, t]) => nowMs - t < 3 * 86400000)));
    }
  }, [user, version, tick, navigate]);

  if (!user || items.length === 0) return null;
  const dismiss = (r: Reminder) => { actions.markReminded(r.kind, r.id, user.id); setItems((x) => x.filter((i) => i.key !== r.key)); };
  const snooze = (r: Reminder, min: number) => {
    const m = readMap(SNOOZE_KEY); m[r.key] = Date.now() + min * 60000; writeMap(SNOOZE_KEY, m);
    setItems((x) => x.filter((i) => i.key !== r.key));
  };
  const fmt = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="reminder-stack" role="status" aria-live="polite">
      {items.slice(0, 3).map((r) => (
        <div key={r.key} className="reminder">
          <div className="reminder__icon"><BellRing size={18} /></div>
          <div className="reminder__main" onClick={() => navigate(r.to)}>
            <div className="strong">{r.title}</div>
            <div className="subtle">{r.sub} · {fmt.format(r.when)}</div>
            <div className="row gap-sm" style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
              <button className="btn btn-primary btn-sm" onClick={() => dismiss(r)}>Tamam</button>
              <button className="btn btn-secondary btn-sm" onClick={() => snooze(r, 10)}><Clock size={13} /> 10 dk</button>
              <button className="btn btn-secondary btn-sm" onClick={() => snooze(r, 60)}>1 saat</button>
            </div>
          </div>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => dismiss(r)} aria-label="Kapat"><X size={14} /></button>
        </div>
      ))}
      {items.length > 3 && <div className="reminder reminder--more">+{items.length - 3} hatırlatma daha</div>}
    </div>
  );
}
