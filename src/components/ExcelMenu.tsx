// Her menü sayfasında "Excel" düğmesi: dışa aktar / içe aktar (önizlemeli).
// İçe aktarmada aynı Kayıt No'lu kayıtlar güncellenir, Kayıt No'su boş satırlar yeni kayıt olur.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { actions, getDb, usePermissions } from '@/data/store';
import { buildSheets, downloadWorkbook, pickSheet, readWorkbook, type Committer, type ImportPlan, type Row, type SheetDef } from '@/lib/sheets';
import { loadRegistry } from '@/lib/certRegistry';
import { today } from '@/lib/utils';
import { Modal, useToast } from './ui';

let SHEETS: SheetDef[] | null = null;
export const allSheets = () => (SHEETS ??= buildSheets());
export const sheetByKey = (key: string) => allSheets().find((s) => s.key === key)!;

export const committer: Committer = {
  importRecords: (k, items, label) => actions.importRecords(k, items, label),
  importCertificates: (d) => actions.importCertificates(d),
  saveCompany: (c) => actions.saveCompany(c),
  saveLists: (l) => actions.saveLists(l),
};

const fileSafe = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export interface ExtraItem { label: string; icon?: JSX.Element; onClick: () => void }

/** Sayfa başlığındaki Excel menüsü */
export function ExcelMenu({ sheet, extra, importOverride }: { sheet: string; extra?: ExtraItem[]; importOverride?: () => void }) {
  const { can } = usePermissions();
  const toast = useToast();
  const def = sheetByKey(sheet);
  const [open, setOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 270)) });
    const close = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const hide = () => setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
  }, [open]);
  const canExport = can(def.perm) && can('export.data');
  const canImport = !def.readOnly && !!def.plan && (!def.editPerm || can(def.editPerm));
  if (!canExport && !canImport && !extra?.length) return null;
  const exportNow = async () => {
    setOpen(false);
    try { await downloadWorkbook(`${fileSafe(def.title)}-${today()}.xlsx`, [{ title: def.title, data: def.build(getDb()) }]); }
    catch { toast('Excel dosyası oluşturulamadı.', 'error'); }
  };
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button className="btn btn-secondary" onClick={() => setOpen((v) => !v)} aria-expanded={open}><FileSpreadsheet size={16} /> Excel <ChevronDown size={14} /></button>
      {open && pos && createPortal(
        <div ref={popRef} className="popover popover--excel" style={{ padding: '6px 0', minWidth: 250, position: 'fixed', top: pos.top, left: pos.left, right: 'auto', zIndex: 200 }}>
          {canExport && <button className="menu-item" onClick={() => void exportNow()}><Download size={15} /> Excel'e aktar</button>}
          {canImport && <button className="menu-item" onClick={() => { setOpen(false); if (importOverride) importOverride(); else setImporting(true); }}><Upload size={15} /> Excel'den içe aktar / güncelle</button>}
          {extra?.map((x) => <button key={x.label} className="menu-item" onClick={() => { setOpen(false); x.onClick(); }}>{x.icon ?? <Download size={15} />} {x.label}</button>)}
        </div>, document.body,
      )}
      <ImportModal open={importing} onClose={() => setImporting(false)} defs={[def]} />
    </div>
  );
}

/** Excel dosyasını okur, her sayfa için ne olacağını gösterir, onayla uygular. */
export function ImportModal({ open, onClose, defs, planOverride, bookPlan, title, subtitle }: {
  open: boolean; onClose: () => void; defs: SheetDef[];
  /** Özel planlayıcı (örn. İş Takibi'nde seçili tür) */
  planOverride?: (rows: Row[]) => ImportPlan;
  /** Dosyanın tüm sayfalarını birlikte planlar (bakanlık listeleri) */
  bookPlan?: (book: { name: string; rows: Row[] }[]) => ImportPlan[];
  title?: string;
  subtitle?: string;
}) {
  const { user, can } = usePermissions();
  const toast = useToast();
  const [plans, setPlans] = useState<ImportPlan[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setPlans(null); setFileName(''); setMissing([]); } }, [open]);

  const read = async (file?: File) => {
    if (!file || !user) return;
    setBusy(true); setFileName(file.name);
    try {
      const book = await readWorkbook(file);
      await loadRegistry();
      if (bookPlan) { setPlans(bookPlan(book)); setMissing([]); return; }
      const ctx = { db: getDb(), me: user.id };
      const out: ImportPlan[] = [];
      const miss: string[] = [];
      for (const d of defs) {
        if (d.readOnly || !d.plan || (d.editPerm && !can(d.editPerm))) continue;
        const s = defs.length === 1 ? pickSheet(book, d) ?? book[0] : book.find((b) => b.name.trim().toLocaleLowerCase('tr-TR') === d.title.slice(0, 31).toLocaleLowerCase('tr-TR'));
        if (!s) { if (defs.length > 1) miss.push(d.title); continue; }
        out.push(planOverride ? planOverride(s.rows) : d.plan(ctx, s.rows, committer));
      }
      setPlans(out); setMissing(miss);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Dosya okunamadı.', 'error');
    } finally { setBusy(false); }
  };
  const total = useMemo(() => (plans ?? []).reduce((a, p) => ({ c: a.c + p.created, u: a.u + p.updated }), { c: 0, u: 0 }), [plans]);
  const apply = async () => {
    if (!plans) return;
    setBusy(true);
    try { for (const p of plans) await p.apply(); }
    catch { toast('Kaydedilemedi; tarayıcı depolama alanı dolmuş olabilir.', 'error'); return; }
    finally { setBusy(false); }
    toast(`İçe aktarıldı: ${total.c} yeni, ${total.u} güncellendi.`);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title={title ?? (defs.length === 1 ? `${defs[0].title} · Excel'den içe aktar` : "Excel'den geri yükle")}
      subtitle={subtitle ?? "Önce dışa aktardığınız dosyayı Excel'de düzenleyin. “Kayıt No” sütunu dolu satırlar güncellenir, boş olanlar yeni kayıt olarak eklenir. Dosyadan silinen satırlar CRM'den silinmez."}
      footer={<>
        <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
        <button className="btn btn-primary" disabled={busy || !plans || total.c + total.u === 0} onClick={() => void apply()}><CheckCircle2 size={15} /> {total.c + total.u ? `Uygula (${total.c} yeni, ${total.u} güncelleme)` : 'Uygula'}</button>
      </>}>
      <input ref={fileRef} type="file" accept=".xlsx,.xlsm" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="import-drop" onClick={() => fileRef.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void read(e.dataTransfer.files[0]); }}>
        <FileSpreadsheet size={26} />
        <div className="strong">{busy ? 'Okunuyor…' : fileName || 'Excel dosyası seçin veya buraya sürükleyin'}</div>
        <div className="subtle">.xlsx</div>
      </div>
      {defs.length === 1 && defs[0].hint && <p className="subtle" style={{ marginTop: 10 }}>{defs[0].hint}</p>}
      {plans && (
        <div style={{ marginTop: 14 }}>
          {plans.length === 0 && <div className="alert alert--warning"><AlertTriangle size={16} /> Dosyada içe aktarılacak uygun sayfa bulunamadı.</div>}
          {plans.map((p) => (
            <div key={p.sheet} className="import-plan">
              <div className="row-between">
                <span className="strong">{p.sheet}</span>
                <span className="subtle">{p.created} yeni · {p.updated} güncelleme{p.skipped ? ` · ${p.skipped} atlandı` : ''}{!p.created && !p.updated && !p.skipped ? ' · değişiklik yok' : ''}</span>
              </div>
              {p.notes.map((n) => <div key={n} className="subtle" style={{ marginTop: 4 }}>• {n}</div>)}
              {p.errors.length > 0 && (
                <ul className="import-plan__errors">
                  {p.errors.slice(0, 12).map((e, i) => <li key={i}><span className="num">Satır {e.row}:</span> {e.msg}</li>)}
                  {p.errors.length > 12 && <li>… ve {p.errors.length - 12} uyarı daha</li>}
                </ul>
              )}
            </div>
          ))}
          {missing.length > 0 && <p className="subtle" style={{ marginTop: 8 }}>Dosyada olmayan sayfalar (değişmeyecek): {missing.join(', ')}</p>}
        </div>
      )}
    </Modal>
  );
}
