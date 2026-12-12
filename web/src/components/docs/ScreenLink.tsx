"use client";

import { useRef, useState, type ReactNode } from "react";
import css from "./Docs.module.css";

type Note = { title: string; body: string; style: { left?: string; right?: string; top?: string; bottom?: string } };

/**
 * Ties the numbers on a picture to their descriptions. Pointing at a number, or reaching it with the keyboard,
 * outlines its part and shows the description beside it. The list under the picture is readable without this.
 */
export function ScreenLink({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState<Note>();

  function point(target: EventTarget | null) {
    const from = (target as HTMLElement | null)?.closest<HTMLElement>("a[data-part], li[data-part]");
    const parts = root.current?.querySelectorAll<HTMLElement>("[data-part]") ?? [];
    for (const part of parts) part.toggleAttribute("data-on", part.dataset.part === from?.dataset.part);
    const picture = from?.parentElement;
    const text = from && [...parts].find((part) => part.matches("li") && part.dataset.part === from.dataset.part);
    if (!from?.matches("a") || !picture || !text) { setNote(undefined); return; }
    const [x, y] = [from.offsetLeft, from.offsetTop];
    const [width, height] = [picture.offsetWidth, picture.offsetHeight];
    setNote({
      title: text.querySelector("h3")?.textContent ?? "",
      body: text.querySelector("p")?.textContent ?? "",
      style: {
        ...(x > width / 2 ? { right: `${width - x - 11}px` } : { left: `${x - 11}px` }),
        ...(y > height / 2 ? { bottom: `${height - y + 20}px` } : { top: `${y + 20}px` }),
      },
    });
  }

  return <div ref={root} className={css.linked} onPointerOver={(event) => point(event.target)} onPointerLeave={() => point(null)}
    onFocus={(event) => point(event.target)} onBlur={() => point(null)}>
    {children}
    {/* The picture is the first child and starts at the same corner, so the note can be placed from its size. */}
    {note && <div className={css.note} style={note.style} aria-hidden="true"><strong>{note.title}</strong>{note.body}</div>}
  </div>;
}
