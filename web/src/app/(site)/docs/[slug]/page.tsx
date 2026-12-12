import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnnotatedScreen } from "@/components/docs/AnnotatedScreen";
import css from "@/components/docs/Docs.module.css";
import { DocsTurn } from "@/components/docs/DocsTurn";
import { docsHref, docsPages } from "@/lib/docs/pages";
import { marksOf, restOf } from "@/lib/docs/screens";

type Props = { params: Promise<{ slug: string }> };

/** Every docs page is built ahead of time, so the full text is in the first response. */
export const dynamicParams = false;
export const generateStaticParams = () => docsPages.map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = docsPages.find((item) => item.slug === slug);
  return page ? { title: `${page.title} · Documentation`, description: page.description, alternates: { canonical: docsHref(slug) } } : {};
}

export default async function DocsPage({ params }: Props) {
  const { slug } = await params;
  const page = docsPages.find((item) => item.slug === slug);
  if (!page) notFound();
  const marks = marksOf(page);
  const rest = restOf(page);
  const [restTitle, restText] = page.restHead ?? ["Also on this page", "Parts that show only in some cases, such as messages, empty lists and open menus."];
  return <>
    <header className={css.intro}>
      <h1>{page.title}</h1>
      <div className={css.lead}>{page.intro.map((text) => <p key={text}>{text}</p>)}</div>
    </header>
    {page.tasks.length > 0 && <div className={css.tasks}>
      {page.tasks.map((task) => <section key={task.title}>
        <h2>{task.title}</h2>
        <ol>{task.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        {task.note && <p>{task.note}</p>}
      </section>)}
    </div>}
    {page.screens.map((screen, index) => <AnnotatedScreen key={screen.shot} {...screen} marks={marks[index]!} />)}
    {rest.length > 0 && <section className={css.rest} aria-labelledby="also">
      <h2 id="also">{restTitle}</h2>
      <p>{restText}</p>
      <dl>{rest.map((item) => <div key={item.key}><dt>{item.title}</dt><dd>{item.body}</dd></div>)}</dl>
    </section>}
    <DocsTurn slug={slug} />
  </>;
}
