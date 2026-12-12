"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import styles from "./ErrorScene.module.css";

type Props = {
  code: string;
  title: ReactNode;
  lead: ReactNode;
  file: { name: string; meta: string; status: string; reason: string };
  actions: ReactNode;
};

/** Shared stage for the 404 and error pages: big code behind a moderation-queue card. */
export function ErrorScene({ code, title, lead, file, actions }: Props) {
  const stage = useRef<HTMLElement>(null);

  // Gentle parallax: the big code and the card drift a few pixels with the pointer.
  useEffect(() => {
    const element = stage.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let goalX = 0;
    let goalY = 0;
    let x = 0;
    let y = 0;
    const tick = () => {
      x += (goalX - x) * 0.06;
      y += (goalY - y) * 0.06;
      element.style.setProperty("--px", x.toFixed(3));
      element.style.setProperty("--py", y.toFixed(3));
      if (Math.abs(goalX - x) > 0.001 || Math.abs(goalY - y) > 0.001) frame = requestAnimationFrame(tick);
      else frame = 0;
    };
    const move = (event: PointerEvent) => {
      const rect = element.getBoundingClientRect();
      goalX = (event.clientX - rect.left) / rect.width - 0.5;
      goalY = (event.clientY - rect.top) / rect.height - 0.5;
      if (!frame) frame = requestAnimationFrame(tick);
    };
    element.addEventListener("pointermove", move);
    return () => {
      element.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className={styles.page}>
      <section ref={stage} className={styles.stage} aria-labelledby="error-title">
        <span className={styles.word} aria-hidden="true">{code}</span>
        <div className={styles.text}>
          <h1 id="error-title" className={styles.title}>{title}</h1>
          <p className={styles.lead}>{lead}</p>
          <div className={styles.actions}>{actions}</div>
          <form className={styles.search} action="/browse" role="search">
            <Icon name="search" size={16} />
            <label className={styles.hidden} htmlFor="error-search">Search course files</label>
            <input id="error-search" name="q" placeholder="Search course files instead" autoComplete="off" />
            <button type="submit" aria-label="Search"><Icon name="arrow" size={16} /></button>
          </form>
        </div>

        <div className={styles.card} aria-label="Moderation queue">
          <header className={styles.cardHead}>
            <span>Moderation queue</span>
            <span>1 item</span>
          </header>
          <div className={styles.row}>
            <span className={styles.mark}>PDF</span>
            <span className={styles.rowText}>
              <span className={styles.code}>ERR-{code}</span>
              <b>{file.name}</b>
              <em>{file.meta}</em>
            </span>
          </div>
          <dl className={styles.facts}>
            <div><dt>Status</dt><dd><i className={styles.dot} />{file.status}</dd></div>
            <div><dt>Reason</dt><dd>{file.reason}</dd></div>
          </dl>
          <span className={styles.download} aria-hidden="true">
            <Icon name="file" size={15} /> <s>Download</s>
          </span>
        </div>
      </section>
    </div>
  );
}

export function PrimaryAction({ href, children }: { href: string; children: ReactNode }) {
  return <Link className={styles.white} href={href}>{children} <Icon name="arrow" size={16} /></Link>;
}

export function SecondaryAction({ href, onClick, children }: { href?: string; onClick?: () => void; children: ReactNode }) {
  return href
    ? <Link className={styles.glass} href={href}>{children}</Link>
    : <button type="button" className={styles.glass} onClick={onClick}>{children}</button>;
}
