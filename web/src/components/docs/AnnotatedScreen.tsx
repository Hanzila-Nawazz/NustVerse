import Image, { type StaticImageData } from "next/image";
import type { DocsScreen } from "@/lib/docs/pages";
import type { marksOf } from "@/lib/docs/screens";
import css from "./Docs.module.css";
import { ScreenLink } from "./ScreenLink";

type Props = DocsScreen & { marks: ReturnType<typeof marksOf>[number] };

/** A picture of one screen with numbers on its parts, and the description of each number under it. */
export async function AnnotatedScreen({ shot, title, text, marks }: Props) {
  const image = ((await import(`@/assets/docs/${shot}.webp`)) as { default: StaticImageData }).default;
  const id = (key: string) => `${shot}-${key.replace(/[^a-zA-Z0-9]+/g, "-")}`;
  return <section className={css.screen} aria-labelledby={`${shot}-title`}>
    <header className={css.screenHead}>
      <h2 id={`${shot}-title`}><a href={`#${shot}-title`}>{title}</a></h2>
      {text && <p>{text}</p>}
    </header>
    <ScreenLink>
      <div className={css.stage}>
        <div className={css.picture} data-explain="docs.picture">
          <Image src={image} alt={`${title}: the NustVerse page${marks.length ? ` with ${marks.length} numbered parts, described below` : ""}`} sizes="(max-width: 1000px) 820px, 85vw" />
          {marks.map(({ key, box: [left, top, width, height] }) => <span key={`box-${key}`} className={css.box} data-part={key} aria-hidden="true"
            style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }} />)}
          {marks.map(({ key, title: name, at: [left, top] }, index) => <a key={key} className={css.marker} data-part={key} href={`#${id(key)}`}
            aria-label={`${index + 1}, ${name}`} style={{ left: `${left}%`, top: `${top}%` }}>{index + 1}</a>)}
        </div>
      </div>
      {marks.length > 0 && <ol className={css.parts}>
        {marks.map(({ key, title: name, body }, index) => <li key={key} id={id(key)} data-part={key}>
          <a className={css.number} href={`#${shot}-title`} aria-label={`${index + 1}, show on the picture`}>{index + 1}</a>
          <div><h3>{name}</h3><p>{body}</p></div>
        </li>)}
      </ol>}
    </ScreenLink>
  </section>;
}
