// Dosya yükleme yardımcıları: boyut sınırı, fotoğrafları küçültme, kayıt oluşturma.
import { actions } from '@/data/store';
import type { EntityRef, StoredFile } from '@/data/types';
import { uid } from './utils';
import { blobUrl, getBlob, putBlob } from './fileStore';

export const MAX_FILE_MB = 15;
const MAX_IMAGE_PX = 1800;

/** Büyük fotoğrafları (telefon kamerası vb.) en uzun kenarı 1800 px olacak şekilde JPEG'e küçültür. */
export async function shrinkImage(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif)/.test(file.type) || file.size < 400_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_PX / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1_500_000) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    return out && out.size < file.size ? out : file;
  } catch { return file; }
}

export interface UploadResult { saved: StoredFile[]; rejected: string[] }

export async function uploadFiles(list: FileList | File[], opts: { owner?: EntityRef; folder: StoredFile['folder']; createdBy: string; description?: string }): Promise<UploadResult> {
  const saved: StoredFile[] = []; const rejected: string[] = [];
  for (const file of Array.from(list)) {
    if (file.size > MAX_FILE_MB * 1024 * 1024) { rejected.push(`${file.name} (${MAX_FILE_MB} MB sınırını aşıyor)`); continue; }
    const blob = await shrinkImage(file);
    const isShrunk = blob !== file;
    const name = isShrunk ? file.name.replace(/\.(png|webp|heic|heif|jpe?g)$/i, '') + '.jpg' : file.name;
    const meta: StoredFile = {
      id: uid('f_'), name, mime: blob.type || file.type || 'application/octet-stream', size: blob.size,
      owner: opts.owner, folder: opts.folder, description: opts.description, createdBy: opts.createdBy, createdAt: new Date().toISOString(),
    };
    try { await putBlob(meta.id, blob); saved.push(meta); } catch { rejected.push(`${file.name} (tarayıcı depolama alanı dolu olabilir)`); }
  }
  actions.addFiles(saved);
  return { saved, rejected };
}

export async function downloadFile(f: StoredFile) {
  const b = await getBlob(f.id);
  if (!b) return false;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = f.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return true;
}

export async function openFile(f: StoredFile) {
  const u = await blobUrl(f.id);
  if (u) window.open(u, '_blank', 'noopener');
  return !!u;
}

export const isImage = (f: Pick<StoredFile, 'mime'>) => f.mime.startsWith('image/');
export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
