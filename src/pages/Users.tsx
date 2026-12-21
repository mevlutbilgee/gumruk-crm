import { Fragment, useMemo, useState } from 'react';
import { KeyRound, Pencil, Search, ShieldCheck, SlidersHorizontal, Trash2, UserPlus } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import { DEFAULT_ROLE_PERMISSIONS, MENU_PERMISSIONS, ROLE_LABELS, type MenuPermRow } from '@/lib/constants';
import { fmtDate, matches, timeAgo } from '@/lib/utils';
import { ADMIN_PASSWORD_HASH, MIN_PASSWORD_LENGTH } from '@/lib/auth';
import type { Permission, Role, User } from '@/data/types';
import { Avatar, Badge, Field, Modal, PageHeader, StatCard, Switch, useConfirm, useToast } from '@/components/ui';
import { ExcelMenu } from '@/components/ExcelMenu';

type Form = Omit<User, 'id' | 'createdAt'> & { id?: string };
const ALL_TABS = MENU_PERMISSIONS.flatMap((s) => s.rows);
/** Kullanıcının görebildiği sekmeler */
const tabsOf = (u: Pick<User, 'role' | 'permissions'>) => (u.role === 'admin' ? ALL_TABS : ALL_TABS.filter((r) => u.permissions?.includes(r.view)));

export default function UsersPage() {
  const { user: me } = usePermissions();
  const toast = useToast();
  const confirm = useConfirm();
  const users = useDb((d) => d.users);
  const customers = useDb((d) => d.customers);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [pwUser, setPwUser] = useState<User | null>(null);
  const [pw, setPw] = useState({ a: '', b: '', err: '' });
  const hasPassword = (u: User) => !!u.passwordHash || (u.id === 'u_admin' && !!ADMIN_PASSWORD_HASH);
  const savePassword = async () => {
    if (!pwUser) return;
    if (pw.a.length < MIN_PASSWORD_LENGTH) { setPw({ ...pw, err: `Şifre en az ${MIN_PASSWORD_LENGTH} karakter olmalı.` }); return; }
    if (pw.a !== pw.b) { setPw({ ...pw, err: 'Şifreler eşleşmiyor.' }); return; }
    await actions.setPassword(pwUser.id, pw.a);
    toast(`${pwUser.name} için şifre belirlendi.`);
    setPwUser(null);
  };

  const rows = useMemo(() => users.filter((u) => matches(q, u.name, u.email, u.title) && (!kind || (kind === 'admin' ? u.role === 'admin' : u.role !== 'admin'))), [users, q, kind]);

  const save = () => {
    if (!form) return;
    if (!form.name.trim() || !/^\S+@\S+\.\S+$/.test(form.email)) { setError('Ad ve geçerli bir e-posta zorunludur.'); return; }
    if (form.role !== 'admin' && !(form.permissions ?? []).length) { setError('En az bir sekme için yetki işaretleyin.'); return; }
    const r = actions.saveUser(form);
    if (!r.ok) { setError(r.error!); return; }
    toast(form.id ? 'Kullanıcı güncellendi.' : 'Kullanıcı eklendi. Giriş yapabilmesi için anahtar simgesinden şifre belirleyin.');
    setForm(null);
  };
  const remove = async (u: User) => {
    const owned = customers.filter((c) => c.ownerId === u.id).length;
    if (!(await confirm({ title: 'Kullanıcı silinsin mi?', danger: true, confirmText: 'Sil',
      message: <>“{u.name}” sistemden kaldırılacak.{owned > 0 && <> Sorumlu olduğu <b>{owned} müşteri</b> size devredilecek.</>} Geçmiş kayıtları korunur. Alternatif olarak hesabı pasif yapabilirsiniz.</> }))) return;
    const r = actions.deleteUser(u.id);
    toast(r.ok ? 'Kullanıcı silindi.' : r.error!, r.ok ? 'success' : 'error');
  };

  return (
    <>
      <PageHeader title="Kullanıcılar" description="Ekip üyeleri ve erişimleri. Her kullanıcının hangi menü sekmesini görüp düzenleyebileceği, kullanıcıyı eklerken veya düzenlerken onay kutularıyla seçilir."
        actions={<><ExcelMenu sheet="users" />{<button className="btn btn-primary" onClick={() => { setError(''); setForm({ name: '', email: '', phone: '', title: '', role: 'sales', active: true, permissions: [...DEFAULT_ROLE_PERMISSIONS.viewer] }); }}><UserPlus size={16} /> Kullanıcı Ekle</button>}</>} />
      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <StatCard label="Toplam kullanıcı" value={users.length} icon={<ShieldCheck size={18} />} />
        <StatCard label="Aktif" value={users.filter((u) => u.active).length} icon={<ShieldCheck size={18} />} tone="success" />
        <StatCard label="Yönetici" value={users.filter((u) => u.role === 'admin').length} icon={<KeyRound size={18} />} tone="danger" />
        <StatCard label="Sekme bazlı yetkili" value={users.filter((u) => u.role !== 'admin').length} icon={<SlidersHorizontal size={18} />} tone="purple" />
      </div>
      <div className="card">
        <div className="filters">
          <div className="filters__search"><Search size={15} /><input className="input" placeholder="Ad, e-posta veya ünvan…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Tüm kullanıcılar</option><option value="admin">Yöneticiler (tam yetki)</option><option value="custom">Sekme bazlı yetkililer</option>
          </select>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Kullanıcı</th><th>Yetkili sekmeler</th><th>Telefon</th><th>Son giriş</th><th>Eklenme</th><th>Durum</th><th className="actions" /></tr></thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td><div className="company-cell"><Avatar name={u.name} /><div><div className="company-cell__name">{u.name} {u.id === me?.id && <span className="subtle">(siz)</span>}</div><div className="company-cell__sub">{u.email}{u.title ? ` · ${u.title}` : ''}</div></div></div></td>
                  <td style={{ maxWidth: 320 }}>{u.role === 'admin' ? <Badge tone="danger">Tam yetki</Badge> : <><Badge tone="primary">{tabsOf(u).length} / {ALL_TABS.length} sekme</Badge><div className="subtle ellipsis" title={tabsOf(u).map((t) => t.label).join(', ')}>{tabsOf(u).map((t) => t.label).join(', ') || 'Yetki yok'}</div></>}</td>
                  <td className="nowrap muted">{u.phone || '—'}</td>
                  <td className="nowrap muted">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Hiç'}{!hasPassword(u) && <div><Badge tone="warning">Şifre yok</Badge></div>}</td>
                  <td className="nowrap muted">{fmtDate(u.createdAt)}</td>
                  <td>
                    <Switch checked={u.active} disabled={u.id === me?.id} onChange={(v) => {
                      const r = actions.saveUser({ ...u, active: v });
                      toast(r.ok ? (v ? 'Kullanıcı aktifleştirildi.' : 'Kullanıcı pasifleştirildi.') : r.error!, r.ok ? 'success' : 'error');
                    }} />
                  </td>
                  <td className="actions">
                    <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { setError(''); setForm({ ...u }); }} aria-label="Düzenle"><Pencil size={14} /></button>
                    <button className="btn btn-ghost btn-icon btn-sm" title="Şifre belirle" onClick={() => { setPw({ a: '', b: '', err: '' }); setPwUser(u); }}><KeyRound size={14} /></button>
                    {u.id !== me?.id && <button className="btn btn-danger-ghost btn-icon btn-sm" onClick={() => remove(u)} aria-label="Sil"><Trash2 size={14} /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} size="lg" title={form?.id ? 'Kullanıcıyı Düzenle' : 'Yeni Kullanıcı'}
        subtitle={!form?.id ? 'Kullanıcıya giriş bağlantısı içeren bir davet e-postası gönderilir.' : undefined}
        footer={<><button className="btn btn-secondary" onClick={() => setForm(null)}>Vazgeç</button><button className="btn btn-primary" onClick={save}>Kaydet</button></>}>
        {form && (
          <div className="form-grid">
            <Field label="Ad soyad" required><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus /></Field>
            <Field label="E-posta" required><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Ünvan"><input className="input" value={form.title ?? ''} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Telefon"><input className="input" value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <div className="span-2">
              <label className="row gap-sm" style={{ marginBottom: 10 }}>
                <Switch checked={form.role === 'admin'} disabled={form.id === me?.id || me?.role !== 'admin'}
                  onChange={(v) => setForm({ ...form, role: v ? 'admin' : 'sales', permissions: v ? undefined : form.permissions ?? [...DEFAULT_ROLE_PERMISSIONS.viewer] })} />
                <span><div className="strong">Tam yetkili yönetici</div><div className="subtle">Açıkken tüm sekmelere erişir; kapalıyken yalnızca aşağıda işaretlenen sekmeler geçerlidir.</div></span>
              </label>
              <PermissionMatrix value={form.role === 'admin' ? null : form.permissions ?? []} onChange={(p) => setForm({ ...form, permissions: p })} />
            </div>
            <div className="row span-2"><Switch checked={form.active} disabled={form.id === me?.id} onChange={(v) => setForm({ ...form, active: v })} /> Aktif hesap</div>
            {error && <div className="callout tone-danger span-2">{error}</div>}
          </div>
        )}
      </Modal>
      <Modal open={!!pwUser} onClose={() => setPwUser(null)} size="sm" title="Şifre belirle" subtitle={pwUser && `${pwUser.name} · ${pwUser.email}`}
        footer={<><button className="btn btn-secondary" onClick={() => setPwUser(null)}>Vazgeç</button><button className="btn btn-primary" onClick={savePassword}>Kaydet</button></>}>
        <div className="stack" style={{ gap: 14 }}>
          <Field label="Yeni şifre" hint={`En az ${MIN_PASSWORD_LENGTH} karakter`}>
            <input className="input" type="password" autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value, err: '' })} autoFocus />
          </Field>
          <Field label="Yeni şifre (tekrar)" error={pw.err}>
            <input className="input" type="password" autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value, err: '' })}
              onKeyDown={(e) => e.key === 'Enter' && savePassword()} />
          </Field>
          <div className="subtle">Demo modunda şifre yalnızca bu tarayıcıda, özet (hash) olarak saklanır.</div>
        </div>
      </Modal>
    </>
  );
}

/**
 * Sekme bazlı yetki tablosu: her menü sekmesi için Görüntüle / Ekle-Düzenle / Sil onay kutuları.
 * Düzenleme işaretlenince görüntüleme de açılır; görüntüleme kaldırılınca o sekmenin tüm yetkileri kalkar.
 */
export function PermissionMatrix({ value, onChange }: { value: Permission[] | null; onChange: (p: Permission[]) => void }) {
  const all = value === null;
  const has = (p: Permission) => all || value!.includes(p);
  const rowPerms = (r: MenuPermRow) => [r.view, ...(r.edit ?? []), ...(r.del ? [r.del] : [])];
  const update = (add: Permission[], remove: Permission[]) => {
    if (all) return;
    const s = new Set(value!); remove.forEach((p) => s.delete(p)); add.forEach((p) => s.add(p));
    onChange([...s]);
  };
  const setView = (r: MenuPermRow, on: boolean) => (on ? update([r.view], []) : update([], rowPerms(r)));
  const setEdit = (r: MenuPermRow, on: boolean) => (on ? update([r.view, ...(r.edit ?? [])], []) : update([], [...(r.edit ?? []), ...(r.del ? [r.del] : [])]));
  const setDel = (r: MenuPermRow, on: boolean) => (on ? update([r.view, ...(r.edit ?? []), r.del!], []) : update([], [r.del!]));
  const rows = MENU_PERMISSIONS.flatMap((s) => s.rows);
  const column = (k: 'view' | 'edit' | 'del', on: boolean) => {
    if (all) return;
    const s = new Set(value!);
    rows.forEach((r) => {
      if (k === 'view') (on ? [r.view] : rowPerms(r)).forEach((p) => (on ? s.add(p) : s.delete(p)));
      if (k === 'edit' && r.edit) (on ? [r.view, ...r.edit] : [...r.edit, ...(r.del ? [r.del] : [])]).forEach((p) => (on ? s.add(p) : s.delete(p)));
      if (k === 'del' && r.del) (on ? [r.view, ...(r.edit ?? []), r.del] : [r.del]).forEach((p) => (on ? s.add(p) : s.delete(p)));
    });
    onChange([...s]);
  };
  const colAll = (k: 'view' | 'edit' | 'del') => rows.filter((r) => (k === 'view' ? true : k === 'edit' ? !!r.edit : !!r.del)).every((r) => (k === 'view' ? has(r.view) : k === 'edit' ? r.edit!.every(has) : has(r.del!)));
  const presets: [string, Permission[]][] = [['manager', DEFAULT_ROLE_PERMISSIONS.manager], ['sales', DEFAULT_ROLE_PERMISSIONS.sales], ['accounting', DEFAULT_ROLE_PERMISSIONS.accounting], ['viewer', DEFAULT_ROLE_PERMISSIONS.viewer]];
  return (
    <div className={all ? 'perm-matrix is-disabled' : 'perm-matrix'}>
      {!all && (
        <div className="row wrap gap-sm" style={{ marginBottom: 10 }}>
          <span className="subtle">Hızlı doldur:</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange(rows.flatMap(rowPerms).filter((p) => p !== 'users.manage' && p !== 'settings.manage'))}>Tümü (yönetim hariç)</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange(rows.map((r) => r.view).filter((p) => p !== 'users.manage' && p !== 'settings.manage' && p !== 'messages.send' && p !== 'cards.manage'))}>Yalnızca görüntüleme</button>
          {presets.map(([r, list]) => <button key={r} type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...list])}>{ROLE_LABELS[r as Role]} şablonu</button>)}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([])}>Temizle</button>
        </div>
      )}
      <div className="table-wrap">
        <table className="table perm-table">
          <thead><tr>
            <th>Menü sekmesi</th>
            {(['view', 'edit', 'del'] as const).map((k) => (
              <th key={k} className="perm-col"><label className="perm-col__head"><input type="checkbox" disabled={all} checked={colAll(k)} onChange={(e) => column(k, e.target.checked)} /> {k === 'view' ? 'Görüntüle' : k === 'edit' ? 'Ekle / Düzenle' : 'Sil'}</label></th>
            ))}
          </tr></thead>
          <tbody>
            {MENU_PERMISSIONS.map((sec) => (
              <Fragment key={sec.section}>
                <tr className="group-row"><td colSpan={4}>{sec.section}</td></tr>
                {sec.rows.map((r) => (
                  <tr key={r.label}>
                    <td><div className="strong">{r.label}</div>{r.hint && <div className="subtle">{r.hint}</div>}</td>
                    <td className="perm-col"><input type="checkbox" aria-label={`${r.label} görüntüle`} disabled={all} checked={has(r.view)} onChange={(e) => setView(r, e.target.checked)} /></td>
                    <td className="perm-col">{r.edit ? <label className="perm-cell"><input type="checkbox" aria-label={`${r.label} ekle/düzenle`} disabled={all} checked={r.edit.every(has)} onChange={(e) => setEdit(r, e.target.checked)} />{r.editLabel && <span className="subtle">{r.editLabel}</span>}</label> : <span className="subtle">—</span>}</td>
                    <td className="perm-col">{r.del ? <input type="checkbox" aria-label={`${r.label} sil`} disabled={all} checked={has(r.del)} onChange={(e) => setDel(r, e.target.checked)} /> : <span className="subtle">—</span>}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
