// ---------------------------------------------------------------------------
// Dosya içerikleri (fotoğraf, PDF, broşür, kartvizit görüntüsü).
// Demo modda tarayıcının IndexedDB'sinde tutulur (localStorage'ın ~5 MB sınırına
// takılmaz). Canlıda aynı arayüz Supabase Storage'a yazacak şekilde değiştirilir;
// meta veri (ad, boyut, bağlı kayıt) her iki durumda da veritabanındaki `files` tablosundadır.
// ---------------------------------------------------------------------------
const DB_NAME = 'gumruk-crm-files';
const STORE = 'blobs';

let dbPromise: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const putBlob = (id: string, blob: Blob) => tx('readwrite', (s) => { s.put(blob, id); });
export const getBlob = (id: string) => tx<Blob>('readonly', (s) => s.get(id)) as Promise<Blob | undefined>;
export function deleteBlobs(ids: string[]) {
  if (!ids.length) return Promise.resolve();
  return tx('readwrite', (s) => { ids.forEach((id) => s.delete(id)); }).catch(() => undefined);
}
export async function allBlobIds(): Promise<string[]> {
  return ((await tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys())) ?? []).map(String);
}

/** Tarayıcının bu site için ayırdığı alan (yaklaşık). */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0 } : null;
  } catch { return null; }
}

const urlCache = new Map<string, string>();
/** Görüntüleme için nesne adresi (önbellekli). */
export async function blobUrl(id: string): Promise<string | null> {
  const hit = urlCache.get(id);
  if (hit) return hit;
  const b = await getBlob(id);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  urlCache.set(id, u);
  return u;
}
