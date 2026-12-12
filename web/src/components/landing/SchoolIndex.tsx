"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { landingCampuses, landingTotals, type LandingCampus } from "@/lib/landingCatalogue";
import styles from "./SchoolIndex.module.css";

function Campus({ campus, wide }: { campus: LandingCampus; wide?: boolean }) {
  const headingId = `campus-${campus.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section className={wide ? `${styles.campus} ${styles.wide}` : styles.campus} data-explain="landing.campus" data-index-group
      aria-labelledby={headingId}>
      <header className={styles.campusHead}>
        <h3 id={headingId} className={styles.campusName}>{campus.name}</h3>
        <span className={styles.campusMeta} data-explain="landing.campusMeta">
          {campus.city} · {campus.schools.length} {campus.schools.length === 1 ? "school" : "schools"}
        </span>
      </header>
      <ul className={styles.schools}>
        {campus.schools.map((school, index) => (
          <li key={school.id} style={{ ["--i" as string]: Math.min(index, 12) }}>
            <Link className={styles.school} data-explain="landing.school" href={`/browse?school=${encodeURIComponent(school.abbr)}`}>
              <span className={styles.abbr}>{school.abbr}</span>
              <span className={styles.name}>{school.name}</span>
              <span className={styles.count} data-explain="landing.schoolCount">{school.courses.toLocaleString("en-US")}</span>
              {school.codes.length ? (
                <span className={styles.codes} data-explain="landing.schoolCodes" aria-hidden="true">{school.codes.join("  ·  ")}</span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SchoolIndex() {
  const root = useRef<HTMLElement>(null);

  // Groups come in when they scroll into view and go back out when they
  // leave below the fold, so scrolling up reverses the animation.
  useEffect(() => {
    const groups = root.current?.querySelectorAll("[data-index-group]") ?? [];
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      groups.forEach((group) => group.setAttribute("data-in", "true"));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) entry.target.setAttribute("data-in", "true");
        else if (entry.boundingClientRect.top > 0) entry.target.setAttribute("data-in", "false");
      }
    }, { threshold: 0.12 });
    groups.forEach((group) => observer.observe(group));
    return () => observer.disconnect();
  }, []);

  const [main, ...others] = landingCampuses;

  return (
    <section ref={root} id="schools" className={styles.index} data-explain="landing.schools" aria-labelledby="schools-title">
      <div className={styles.inner}>
        <div className={styles.head} data-index-group>
          <h2 id="schools-title" className={styles.title}>Every school, every campus.</h2>
          <p className={styles.sub}>
            {landingTotals.schools} schools and {landingTotals.courses.toLocaleString("en-US")} courses across {landingTotals.campuses} campuses.
            Pick a school to see its courses.
          </p>
        </div>
        {main ? <Campus campus={main} wide /> : null}
        <div className={styles.grid}>
          {others.map((campus) => <Campus key={campus.name} campus={campus} />)}
        </div>
      </div>
    </section>
  );
}
