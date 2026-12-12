import { query, request, sessionUser } from "./api";
import type { Catalogue, Page } from "./api-types";

// Catalogue lists change rarely but are requested by browse, contribute and
// profile on every visit. Keep finished lists for a few minutes per user.
const ttl = 5 * 60 * 1000;
const batch = 4;
const cache = new Map<string, { at: number; items: unknown[] }>();
const storageKey = "nustverse.catalogue";

type Entry = { at: number; items: unknown[] };

// Full page loads lose the in-memory map, so finished lists are also kept in
// sessionStorage (same tab only). Storage errors simply skip persistence.
function stored(key: string): Entry | undefined {
  try {
    const all = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}") as Record<string, Entry>;
    return all[key];
  } catch {
    return undefined;
  }
}

function store(key: string, entry: Entry) {
  try {
    const all = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}") as Record<string, Entry>;
    for (const [name, value] of Object.entries(all)) if (Date.now() - value.at >= ttl) delete all[name];
    all[key] = entry;
    sessionStorage.setItem(storageKey, JSON.stringify(all));
  } catch {
    // Quota exceeded or storage unavailable: memory cache still applies.
  }
}

export function clearCatalogueCache() {
  cache.clear();
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    // Storage unavailable.
  }
}

export async function listCatalogue<K extends keyof Catalogue>(
  name: K, filters: Record<string, string> = {}, signal?: AbortSignal,
) {
  const key = `${sessionUser() ?? ""}|${query(`/catalogue/${name}`, filters)}`;
  const cached = cache.get(key) ?? (typeof window === "undefined" ? undefined : stored(key));
  if (cached && Date.now() - cached.at < ttl) {
    cache.set(key, cached);
    return cached.items.slice() as Catalogue[K][];
  }

  const fetchPage = (page: number) => request<Page<Catalogue[K]>>(
    query(`/catalogue/${name}`, { ...filters, page, per_page: 100 }), { signal },
  );
  const first = await fetchPage(1);
  const items: Catalogue[K][] = [...first.items];
  // The API returns no total count, so long lists (over 3,000 courses) used to
  // load one page after another. Fetch the remaining pages in small parallel
  // batches instead, keeping server order.
  let more = first.pagination.has_more;
  for (let start = 2; more && start <= 500; start += batch) {
    const pages = await Promise.all(Array.from(
      { length: Math.min(batch, 501 - start) }, (_, index) => fetchPage(start + index),
    ));
    for (const result of pages) {
      items.push(...result.items);
      more = result.pagination.has_more;
      if (!more) break;
    }
  }
  const entry = { at: Date.now(), items };
  cache.set(key, entry);
  if (typeof window !== "undefined") store(key, entry);
  return items.slice();
}
