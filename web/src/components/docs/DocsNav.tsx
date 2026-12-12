"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import css from "./Docs.module.css";

type Item = { href: string; title: string };

/** The list of docs pages. On small screens it folds into one line above the page. */
export function DocsNav({ groups }: { groups: { title: string; pages: Item[] }[] }) {
  const pathname = usePathname();
  const fold = useRef<HTMLDetailsElement>(null);
  useEffect(() => { fold.current?.removeAttribute("open"); }, [pathname]);
  const current = groups.flatMap((group) => group.pages).find((page) => page.href === pathname);
  const list = <>
    <Link className={css.navLink} data-explain="docs.home" href="/docs" aria-current={pathname === "/docs" ? "page" : undefined}>Overview</Link>
    {groups.map((group) => <section key={group.title} className={css.navGroup}>
      <h2 className={css.navTitle}>{group.title}</h2>
      <ul>{group.pages.map((page) => <li key={page.href}>
        <Link className={css.navLink} data-explain="docs.page" href={page.href} aria-current={page.href === pathname ? "page" : undefined}>{page.title}</Link>
      </li>)}</ul>
    </section>)}
  </>;
  return <>
    <nav className={css.nav} aria-label="Documentation">{list}</nav>
    <details ref={fold} className={css.fold}>
      <summary data-explain="docs.menu">{current?.title ?? "Overview"}<span>All docs</span></summary>
      <nav aria-label="Documentation pages">{list}</nav>
    </details>
  </>;
}
