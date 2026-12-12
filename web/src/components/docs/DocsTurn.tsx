import Link from "next/link";
import { docsHref, docsPages } from "@/lib/docs/pages";
import css from "./Docs.module.css";

/** Links to the page before and the page after this one, in the order of the menu. */
export function DocsTurn({ slug }: { slug: string }) {
  const at = docsPages.findIndex((page) => page.slug === slug);
  const [previous, next] = [docsPages[at - 1], docsPages[at + 1]];
  return <nav className={css.turn} aria-label="Previous and next page">
    {previous && <Link data-explain="docs.previous" href={docsHref(previous.slug)}><span>Previous</span>{previous.title}</Link>}
    {next && <Link data-explain="docs.next" href={docsHref(next.slug)}><span>Next</span>{next.title}</Link>}
  </nav>;
}
