"use client";

import { useEffect, useRef } from "react";
import { FileBadge } from "@/components/ui/FileBadge";
import { hueStyle } from "@/lib/school";
import styles from "./HeroScene.module.css";

type Tile =
  | { kind: "course"; code: string; school: string; detail: string; x: number; y: number; depth: number; delay: number }
  | { kind: "file"; format: string; code: string; school: string; title: string; x: number; y: number; depth: number; delay: number };

// Positions are percentages of the scene; depth drives parallax strength.
const tiles: Tile[] = [
  { kind: "course", code: "CS-212", school: "SEECS", detail: "Object oriented programming", x: 4, y: 8, depth: 0.6, delay: 0 },
  { kind: "file", format: "pdf", code: "CS-250", school: "SEECS", title: "Final exam, Fall 2025", x: 40, y: 2, depth: 1, delay: 1.2 },
  { kind: "course", code: "MATH-121", school: "SNS", detail: "Probability and statistics", x: 54, y: 34, depth: 0.45, delay: 0.6 },
  { kind: "file", format: "pptx", code: "SE-315", school: "SEECS", title: "Lecture 6 slides", x: 0, y: 44, depth: 0.9, delay: 2 },
  { kind: "file", format: "docx", code: "ME-211", school: "SMME", title: "Lab 4 manual", x: 34, y: 66, depth: 0.7, delay: 0.9 },
  { kind: "course", code: "ACC-101", school: "NBS", detail: "Financial accounting", x: 56, y: 74, depth: 1.1, delay: 1.6 },
];

export function HeroScene() {
  const scene = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = scene.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let mx = 0;
    let my = 0;
    const paint = () => {
      frame = 0;
      element.style.setProperty("--mx", mx.toFixed(3));
      element.style.setProperty("--my", my.toFixed(3));
      element.style.setProperty("--sy", String(Math.min(window.scrollY, 600)));
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(paint); };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      mx = event.clientX / window.innerWidth - 0.5;
      my = event.clientY / window.innerHeight - 0.5;
      queue();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("scroll", queue, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", queue);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={scene} className={styles.scene} aria-hidden="true">
      <div className={styles.orbA} />
      <div className={styles.orbB} />
      {tiles.map((tile) => (
        <div key={`${tile.kind}-${tile.code}-${tile.x}`} className={styles.layer}
          style={{ left: `${tile.x}%`, top: `${tile.y}%`, ["--depth" as string]: tile.depth }}>
          <div className={`${styles.float} hue`} style={{ ...hueStyle(tile.school), animationDelay: `-${tile.delay * 2}s` }}>
            {tile.kind === "course" ? (
              <div className={styles.course}>
                <span className={styles.school}>{tile.school}</span>
                <span className={styles.code}>{tile.code}</span>
                <span className={styles.detail}>{tile.detail}</span>
              </div>
            ) : (
              <div className={styles.file}>
                <FileBadge format={tile.format} size="sm" />
                <span className={styles.fileText}>
                  <span className={styles.fileCode}>{tile.code}</span>
                  <span className={styles.fileTitle}>{tile.title}</span>
                </span>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
