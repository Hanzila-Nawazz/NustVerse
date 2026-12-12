import type { ReactNode } from "react";
import css from "@/components/docs/Docs.module.css";
import { DocsNav } from "@/components/docs/DocsNav";
import { docsGroups, docsHref } from "@/lib/docs/pages";

export default function DocsLayout({ children }: { children: ReactNode }) {
  const groups = docsGroups.map(({ title, pages }) => ({ title, pages: pages.map((page) => ({ href: docsHref(page.slug), title: page.title })) }));
  return <div className={`container ${css.shell}`}>
    <DocsNav groups={groups} />
    <article className={css.page}>{children}</article>
  </div>;
}
