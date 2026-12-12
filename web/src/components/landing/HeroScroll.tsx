"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { landingTotals } from "@/lib/landingCatalogue";
import { useSession } from "@/lib/session";
import { site } from "@/lib/site";
import styles from "./HeroScroll.module.css";

type Format = "pdf" | "docx" | "pptx";
type FileRow = { title: string; meta: string; size: string; format: Format };

// Example CS-212 files. The cards start around the phone and slide into the
// course list as the visitor scrolls; scrolling back takes them out again.
const files: FileRow[] = [
  { title: "Final Examination", meta: "Past paper · Fall 2025", size: "1.2 MB", format: "pdf" },
  { title: "Midterm Examination", meta: "Past paper · Spring 2025", size: "860 KB", format: "pdf" },
  { title: "Trees and Heaps", meta: "Slides · Fall 2025", size: "2.8 MB", format: "pptx" },
  { title: "Lab 6: Hash Tables", meta: "Lab manual · Fall 2025", size: "420 KB", format: "docx" },
  { title: "Quiz 3 with Solutions", meta: "Past paper · Fall 2024", size: "310 KB", format: "pdf" },
];

// Start offsets around the phone, as fractions of the stage size.
// The intro text sits on the left, so the files wait on the right.
const starts = [
  { x: 0.29, y: -0.33, r: -4 },
  { x: 0.36, y: -0.17, r: 3 },
  { x: 0.27, y: -0.01, r: 2 },
  { x: 0.37, y: 0.15, r: -3 },
  { x: 0.3, y: 0.31, r: -2 },
];

const formatLabel: Record<Format, string> = { pdf: "PDF", docx: "DOC", pptx: "PPT" };

function Row({ file }: { file: FileRow }) {
  return (
    <>
      <span className={styles.glyph} data-format={file.format} aria-hidden="true">{formatLabel[file.format]}</span>
      <span className={styles.rowText}>
        <span className={styles.rowTitle}>{file.title}</span>
        <span className={styles.rowMeta}>{file.meta}</span>
      </span>
      <span className={styles.rowSize}>{file.size}</span>
    </>
  );
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function HeroScroll() {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const signedIn = Boolean(useSession());
  const word = useRef<HTMLParagraphElement>(null);
  const slots = useRef<(HTMLLIElement | null)[]>([]);
  const cards = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 900px)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let active = false;
    let geometry: { x: number; y: number; width: number }[] = [];
    let stageBox = { width: 0, height: 0 };

    function measure() {
      const box = stage.current?.getBoundingClientRect();
      if (!box) return;
      stageBox = { width: box.width, height: box.height };
      geometry = slots.current.map((slot) => {
        const rect = slot?.getBoundingClientRect();
        return rect ? { x: rect.left - box.left, y: rect.top - box.top, width: rect.width } : { x: 0, y: 0, width: 0 };
      });
      cards.current.forEach((card, index) => {
        const slot = geometry[index];
        if (!card || !slot) return;
        card.style.left = `${slot.x}px`;
        card.style.top = `${slot.y}px`;
        card.style.width = `${slot.width}px`;
      });
    }

    // Scroll sets a target; the drawn progress eases towards it every frame,
    // so wheel steps turn into smooth movement in both directions.
    let current = -1;

    function target() {
      const host = section.current;
      if (!host) return 0;
      const rect = host.getBoundingClientRect();
      const travel = Math.max(1, rect.height - (stage.current?.offsetHeight ?? window.innerHeight));
      return clamp(-rect.top / travel);
    }

    function render() {
      frame = 0;
      const goal = target();
      current = current < 0 ? goal : current + (goal - current) * 0.09;
      if (Math.abs(goal - current) < 0.0005) current = goal;
      else frame = window.requestAnimationFrame(render);
      const progress = current;
      if (word.current) word.current.style.transform = `translate(calc(-50% + ${(0.5 - progress) * 14}vw), -50%)`;
      cards.current.forEach((card, index) => {
        const slot = geometry[index];
        if (!card || !slot) return;
        const start = 0.05 + index * 0.16;
        const t = ease(clamp((progress - start) / 0.3));
        const from = starts[index];
        // Start point in stage coordinates, then offset relative to the slot.
        const startX = stageBox.width / 2 + from.x * stageBox.width - slot.width / 2;
        const startY = stageBox.height / 2 + from.y * stageBox.height;
        const dx = (startX - slot.x) * (1 - t);
        const dy = (startY - slot.y) * (1 - t);
        card.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${from.r * (1 - t)}deg)`;
        card.style.setProperty("--lift", String(1 - t));
      });
    }

    function onScroll() {
      if (active && !frame) frame = window.requestAnimationFrame(render);
    }

    function setup() {
      active = wide.matches && !reduced.matches;
      section.current?.setAttribute("data-animated", String(active));
      if (!active) return;
      measure();
      render();
    }

    function onResize() {
      if (!active) return;
      measure();
      render();
    }

    setup();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    wide.addEventListener("change", setup);
    reduced.addEventListener("change", setup);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      wide.removeEventListener("change", setup);
      reduced.removeEventListener("change", setup);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <section ref={section} className={styles.hero} data-explain="landing.hero" data-animated="false" aria-labelledby="hero-title">
      <div ref={stage} className={styles.stage}>
        <p ref={word} className={styles.bigWord} aria-hidden="true">NUSTVERSE</p>

        <div className={styles.phone} data-explain="landing.phone">
          <div className={styles.screen}>
            <div className={styles.statusBar} aria-hidden="true">
              <span>9:41</span>
              <span className={styles.island} />
              <span className={styles.battery} />
            </div>
            <div className={styles.appBar} aria-hidden="true">
              <span className={styles.appLogo}>N</span>
              <span className={styles.appName}>NustVerse</span>
            </div>
            <div className={styles.course}>
              <span className={styles.courseCode}>CS-212 · SEECS</span>
              <span className={styles.courseTitle}>Data Structures and Algorithms</span>
              <span className={styles.tabs} aria-hidden="true">
                <b>Past papers</b><span>Notes</span><span>Slides</span><span>Labs</span>
              </span>
            </div>
            <ul className={styles.list} aria-label="Example files in CS-212">
              {files.map((file, index) => (
                <li key={file.title} ref={(node) => { slots.current[index] = node; }} className={styles.slot} data-explain="landing.sampleFile">
                  <span className={styles.skeleton} aria-hidden="true"><i /><i /></span>
                  <span className={styles.slotRow}><Row file={file} /></span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {files.map((file, index) => (
          <div key={file.title} ref={(node) => { cards.current[index] = node; }} className={styles.card}
            data-explain="landing.sampleFile" aria-hidden="true">
            <Row file={file} />
          </div>
        ))}

        <div className={styles.intro} data-explain="landing.intro">
          <h1 id="hero-title" className={styles.title}>Course files from every NUST school.</h1>
          <p className={styles.lead}>Past papers, notes, slides and lab manuals from earlier batches. Every file is checked by a moderator.</p>
          <div className={styles.actions}>
            {signedIn ? <>
              <Link className={styles.primary} data-explain="landing.dashboard" href="/dashboard">Open your dashboard</Link>
              <Link className={styles.secondary} data-explain="landing.browse" href="/browse">Browse courses</Link>
            </> : <>
              <Link className={styles.primary} data-explain="landing.signup" href="/auth?tab=signup">Create account</Link>
              <Link className={styles.secondary} data-explain="landing.signin" href={site.signIn.href}>Sign in</Link>
            </>}
          </div>
          <p className={styles.totals} data-explain="landing.totals">
            {landingTotals.courses.toLocaleString("en-US")} courses · {landingTotals.schools} schools · {landingTotals.campuses} campuses
          </p>
        </div>
      </div>
    </section>
  );
}
