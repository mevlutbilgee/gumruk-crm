// Kayda bağlı dosyalar (müşteri/aday/kişi/iş klasörü) veya ortak kütüphane (broşürler).
import { useEffect, useRef, useState } from 'react';
import { Camera, Download, ExternalLink, FileText, FolderOpen, Pencil, Trash2, Upload } from 'lucide-react';
import { actions, useDb, usePermissions } from '@/data/store';
import type { EntityRef, StoredFile } from '@/data/types';
import { blobUrl } from '@/lib/fileStore';
import { downloadFile, fmtSize, isImage, MAX_FILE_MB, openFile, uploadFiles } from '@/lib/files';
import { cx, fmtDate, matches } from '@/lib/utils';
import { EmptyState, Field, Modal, useConfirm, useToast } from './ui';

export const FOLDER_LABELS: Record<StoredFile['folder'], string> = {
  general: 'Genel', photo: 'Fotoğraf', document: 'Belge', brochure: 'Broşür', card: 'Kartvizit',
};

export function FileThumb({ file, className }: { file: StoredFile; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (isImage(file)) void blobUrl(file.id).then((u) => alive && setUrl(u));
    return () => { alive = false; };
  }, [file]);
  if (url) return <img src={url} alt={file.name} className={cx('file-thumb', className)} loading="lazy" />;
  const ext = file.name.split('.').pop()?.toUpperCase().slice(0, 4) ?? '';
  return <div className={cx('file-thumb file-thumb--doc', className)}><FileText size={26} /><span>{ext}</span></div>;
}

/** Dosya yükleme alanı: sürükle-bırak, dosya seç ve (telefonda) kamerayla çek. */
export function UploadZone({ owner, folder, onDone, compact, accept }: { owner?: EntityRef; folder: StoredFile['folder']; onDone?: (files: StoredFile[]) => void; compact?: boolean; accept?: string }) {
  const { user } = usePermissions();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const cam = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const handle = async (list: FileList | null) => {
    if (!list?.length || !user) return;
    setBusy(true);
    const r = await uploadFiles(list, { owner, folder, createdBy: user.id });
    setBusy(false);
    if (r.saved.length) toast(`${r.saved.length} dosya yüklendi.`);
    if (r.rejected.length) toast(`Yüklenemedi: ${r.rejected.join(', ')}`, 'error');
    onDone?.(r.saved);
  };
  return (
    <div className={cx('upload-zone', drag && 'drag', compact && 'upload-zone--compact')}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); void handle(e.dataTransfer.files); }}>
      <input ref={input} type="file" multiple hidden accept={accept} onChange={(e) => { void handle(e.target.files); e.target.value = ''; }} />
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void handle(e.target.files); e.target.value = ''; }} />
      <div className="upload-zone__text">
        <Upload size={18} />
        <span>{busy ? 'Yükleniyor…' : <>Dosyaları buraya sürükleyin <span className="subtle">· en fazla {MAX_FILE_MB} MB, fotoğraflar otomatik küçültülür</span></>}</span>
      </div>
      <div className="row gap-sm wrap">
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => input.current?.click()}><FolderOpen size={15} /> Dosya seç</button>
        <button type="button" className="btn btn-secondary btn-sm upload-zone__cam" disabled={busy} onClick={() => cam.current?.click()}><Camera size={15} /> Fotoğraf çek</button>
      </div>
    </div>
  );
}

function RenameModal({ file, onClose }: { file: StoredFile | null; onClose: () => void }) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [folder, setFolder] = useState<StoredFile['folder']>('general');
  useEffect(() => { if (file) { setName(file.name); setDesc(file.description ?? ''); setFolder(file.folder); } }, [file]);
  return (
    <Modal open={!!file} onClose={onClose} title="Dosya bilgileri" footer={<>
      <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      <button className="btn btn-primary" onClick={() => { if (file) actions.updateFile(file.id, { name: name.trim() || file.name, description: desc.trim() || undefined, folder }); onClose(); }}>Kaydet</button>
    </>}>
      <div className="form-grid">
        <Field label="Dosya adı" className="span-2"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Tür">
          <select className="select" value={folder} onChange={(e) => setFolder(e.target.value as StoredFile['folder'])}>
            {Object.entries(FOLDER_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Açıklama"><input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Örn. Ürün kataloğu 2026" /></Field>
      </div>
    </Modal>
  );
}

/** Dosya ızgarası: önizleme, aç, indir, düzenle, sil. */
export function FileGrid({ files, canManage, emptyText }: { files: StoredFile[]; canManage: boolean; emptyText?: string }) {
  const confirm = useConfirm();
  const toast = useToast();
  const users = useDb((d) => d.users);
  const [edit, setEdit] = useState<StoredFile | null>(null);
  if (!files.length) return <EmptyState icon={<FolderOpen size={22} />} title="Dosya yok" text={emptyText ?? 'Henüz dosya yüklenmedi.'} />;
  const open = async (f: StoredFile) => { if (!(await openFile(f))) toast('Dosya bu cihazda bulunamadı (başka bir cihazdan yüklenmiş olabilir).', 'error'); };
  return (
    <>
      <div className="file-grid">
        {files.map((f) => (
          <div key={f.id} className="file-card">
            <button type="button" className="file-card__preview" onClick={() => void open(f)} title="Aç"><FileThumb file={f} /></button>
            <div className="file-card__body">
              <div className="strong ellipsis" title={f.name}>{f.name}</div>
              <div className="subtle ellipsis">{FOLDER_LABELS[f.folder]} · {fmtSize(f.size)} · {fmtDate(f.createdAt)}</div>
              {f.description && <div className="subtle ellipsis" title={f.description}>{f.description}</div>}
              <div className="subtle ellipsis">{users.find((u) => u.id === f.createdBy)?.name}</div>
            </div>
            <div className="file-card__actions">
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => void open(f)} aria-label="Aç" title="Aç"><ExternalLink size={15} /></button>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => void downloadFile(f).then((ok) => !ok && toast('Dosya bu cihazda bulunamadı.', 'error'))} aria-label="İndir" title="İndir"><Download size={15} /></button>
              {canManage && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEdit(f)} aria-label="Düzenle" title="Düzenle"><Pencil size={15} /></button>}
              {canManage && <button className="btn btn-ghost btn-icon btn-sm" aria-label="Sil" title="Sil" onClick={async () => {
                if (await confirm({ title: 'Dosya silinsin mi?', message: `“${f.name}” kalıcı olarak silinecek.`, confirmText: 'Sil', danger: true })) { actions.deleteFile(f.id); toast('Dosya silindi.'); }
              }}><Trash2 size={15} /></button>}
            </div>
          </div>
        ))}
      </div>
      <RenameModal file={edit} onClose={() => setEdit(null)} />
    </>
  );
}

/** Bir kaydın dosya klasörü. */
export default function FileManager({ owner, title = 'Dosyalar', description }: { owner: EntityRef; title?: string; description?: string }) {
  const { can } = usePermissions();
  const all = useDb((d) => d.files);
  const [q, setQ] = useState('');
  const files = all.filter((f) => f.owner?.type === owner.type && f.owner.id === owner.id && matches(q, f.name, f.description));
  const canManage = can('files.manage');
  return (
    <div className="card">
      <div className="card__head">
        <div><h3>{title}</h3><div className="subtle">{description ?? 'Firmanın gönderdiği fotoğraf, broşür ve belgeler; bizim gönderdiklerimiz.'}</div></div>
        {files.length > 4 && <input className="input" style={{ maxWidth: 220 }} placeholder="Dosya ara…" value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
      {canManage && <div className="card__body" style={{ paddingBottom: 0 }}><UploadZone owner={owner} folder="general" /></div>}
      <div className="card__body"><FileGrid files={files} canManage={canManage} /></div>
    </div>
  );
}
