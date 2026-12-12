import type { Metadata } from "next";
import Link from "next/link";
import css from "@/components/docs/Docs.module.css";
import { docsGroups, docsHref } from "@/lib/docs/pages";

export const metadata: Metadata = {
  title: "Documentation",
  description: "How to use NustVerse: find and download course files, share your own, follow a review, and run the archive as a moderator or administrator.",
  alternates: { canonical: "/docs" },
};

export default function DocsHome() {
  return <>
    <header className={css.intro}>
      <h1>NustVerse documentation</h1>
      <div className={css.lead}>
        <p>NustVerse is an archive of past papers, notes, lab manuals and slides for NUST courses, shared by students and checked by moderators.</p>
        <p>Each page here covers one screen. It says what the screen is for, how to do the common tasks, and what every numbered part of the picture does.</p>
      </div>
    </header>
    {docsGroups.map((group) => <section key={group.title} className={css.group}>
      <div><h2>{group.title}</h2><p>{group.text}</p></div>
      <ul>{group.pages.map((page) => <li key={page.slug}>
        <Link data-explain="docs.page" href={docsHref(page.slug)}>{page.title}</Link>
        <p>{page.description}</p>
      </li>)}</ul>
    </section>)}
  </>;
}
