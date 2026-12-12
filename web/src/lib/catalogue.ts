import { query, request, sessionUser } from "./api";
import type { Catalogue, Page } from "./api-types";

// Catalogue lists change rarely but are requested by browse, contribute and
// profile on every visit. Keep finished lists for a few minutes per user.
const ttl = 5 * 60 * 1000;
const batch = 4;
const cache = new Map<string, { at: number; items: unknown[] }>();

export function clearCatalogueCache() {
  cache.clear();
}

export async function listCatalogue<K extends keyof Catalogue>(
  name: K, filters: Record<string, string> = {}, signal?: AbortSignal,
) {
  const key = `${sessionUser() ?? ""}|${query(`/catalogue/${name}`, filters)}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < ttl) return cached.items.slice() as Catalogue[K][];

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
  cache.set(key, { at: Date.now(), items });
  return items.slice();
}
