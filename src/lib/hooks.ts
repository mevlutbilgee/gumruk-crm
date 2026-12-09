import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

const LIST_KEY = (path: string) => `gumruk-crm-list:${path}`;

/** Filtre değerlerini URL'de tutar — paylaşılabilir / geri tuşu uyumlu filtreler. */
export function useQueryFilters<K extends string>(keys: readonly K[]) {
  const [params, setParams] = useSearchParams();
  const loc = useLocation();
  // Detay sayfasından "geri" dönüldüğünde liste aynı filtre/sayfa ile açılsın
  useEffect(() => {
    try { sessionStorage.setItem(LIST_KEY(loc.pathname), loc.search); } catch { /* */ }
  }, [loc.pathname, loc.search]);
  const values = Object.fromEntries(keys.map((k) => [k, params.get(k) ?? ''])) as Record<K, string>;
  const set = (k: K, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };
  const clear = () => setParams(new URLSearchParams(), { replace: true });
  const activeCount = keys.filter((k) => values[k]).length;
  return { values, set, clear, activeCount };
}

/** Listenin en son kullanılan filtreleriyle adresi (örn. /customers?city=İzmir) */
export function listHref(path: string): string {
  try { return path + (sessionStorage.getItem(LIST_KEY(path)) ?? ''); } catch { return path; }
}
