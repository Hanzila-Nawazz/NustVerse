import { explanations, type Explanation } from "@/lib/explain";
import type { DocsPage } from "./pages";
import data from "./shots.json";

/** An element on a picture: where its number goes, and its box (left, top, width, height). Percentages of the picture. */
type Mark = { key: string; at: number[]; box: number[] };

const shots = data as Record<string, Mark[]>;

/** Tabs that show on many screens. They are described on one page only: the key start and that page. */
const tabs = [["review.nav.", "review-queue"], ["admin.group.", "administration"], ["admin.section.", "administration"]] as const;

/**
 * The numbered parts of every picture on a page, in the order of its pictures. A part that shows on several pictures
 * is numbered on the first one, so nothing on the page is explained twice.
 */
export function marksOf(page: DocsPage): (Mark & Explanation)[][] {
  const seen = new Set<string>();
  return page.screens.map(({ shot }) => (shots[shot] ?? [])
    .filter(({ key }) => !seen.has(key) && seen.add(key) && !tabs.some(([start, slug]) => key.startsWith(start) && page.slug !== slug))
    .map((mark) => ({ ...mark, ...explanations[mark.key]! })));
}

/** Explained parts of the page that none of its pictures show, such as messages and empty lists. */
export function restOf(page: DocsPage): (Explanation & { key: string })[] {
  const shown = new Set(marksOf(page).flat().map((mark) => mark.key));
  return Object.entries(explanations)
    .filter(([key]) => !shown.has(key) && page.rest?.some((start) => key.startsWith(start)))
    .map(([key, text]) => ({ key, ...text }));
}
