import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import campusPhoto from "@/assets/nust-h12-campus.webp";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { site } from "@/lib/site";
import styles from "./page.module.css";

export const metadata: Metadata = {
  description: site.description,
  alternates: { canonical: "/" },
};

const steps = [
  {
    number: "01",
    title: "Find",
    body: "Search by course code, title, instructor or term, then narrow the results with catalogue filters.",
    href: "/browse",
    linkLabel: "Browse the archive",
  },
  {
    number: "02",
    title: "Verify",
    body: "Every upload is checked and reviewed before publication. Only verified NUST students can download.",
    href: "/auth",
    linkLabel: "Create your account",
  },
  {
    number: "03",
    title: "Share",
    body: "Upload a file or link, confirm you hold the sharing rights, and follow the status from draft to published.",
    href: "/contribute",
    linkLabel: "Share a resource",
  },
] as const;

const catalogue = [
  {
    term: "Catalogue",
    detail: "Campus, school, programme, course, term and instructor.",
  },
  {
    term: "Checks",
    detail:
      "File signatures, malware scans, duplicate detection and content screening.",
  },
  {
    term: "Access",
    detail:
      "Verified NUST students, with signed download links that expire quickly.",
  },
] as const;

export default function HomePage() {
  return (
    <>
      <SiteHeader />

      <main id="main">
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.heroMedia}>
            <Image
              src={campusPhoto}
              alt="The NUST H-12 campus at sunset, with Jinnah Auditorium and the main office across the lawn."
              fill
              priority
              sizes="100vw"
              className={styles.heroImage}
            />
          </div>
          <div className={styles.heroOverlay} aria-hidden="true" />

          <div className={`container ${styles.heroInner}`}>
            <p className={styles.eyebrow}>NUST · SEECS pilot</p>

            <h1 id="hero-title" className={styles.heroTitle}>
              Course material that outlasts the group chat.
            </h1>

            <p className={styles.heroLead}>
              NustVerse is a verified academic archive for NUST students. Find
              past papers, notes and slides by course, term and instructor — and
              pass on what helped you.
            </p>

            <form
              className={styles.search}
              action="/browse"
              method="get"
              role="search"
              aria-labelledby="search-label"
            >
              <label
                id="search-label"
                htmlFor="q"
                className={styles.searchLabel}
              >
                Search the archive
              </label>
              <div className={styles.searchControl}>
                <input
                  id="q"
                  name="q"
                  type="search"
                  placeholder="Course code, title or instructor"
                  autoComplete="off"
                  spellCheck={false}
                  className={styles.searchInput}
                />
                <button type="submit" className={styles.searchButton}>
                  Search <span aria-hidden="true">→</span>
                </button>
              </div>
              <p className={styles.searchHint}>
                Try <span className={styles.term}>CS-330</span>,{" "}
                <span className={styles.term}>Data Structures</span> or{" "}
                <span className={styles.term}>Calculus</span>.
              </p>
            </form>

            <ul className={styles.quickLinks} aria-label="Quick links">
              <li>
                <Link href="/browse">
                  Browse materials <span aria-hidden="true">→</span>
                </Link>
              </li>
              <li>
                <Link href="/contribute">
                  Share a resource <span aria-hidden="true">→</span>
                </Link>
              </li>
              <li>
                <Link href="/auth">
                  Sign in <span aria-hidden="true">→</span>
                </Link>
              </li>
            </ul>
          </div>
        </section>

        <div className={styles.proofBar}>
          <div className="container">
            <ul className={styles.proofList}>
              <li>Verified NUST students only</li>
              <li>Free for students</li>
              <li>Reviewed before publication</li>
            </ul>
          </div>
        </div>

        <section className={styles.explainer} aria-labelledby="why-title">
          <div className={`container ${styles.explainerGrid}`}>
            <h2 id="why-title" className={styles.sectionTitle}>
              Built around how NUST actually organises courses.
            </h2>

            <div className={styles.explainerBody}>
              <p>
                Academic material usually lives in WhatsApp groups and personal
                drives. It disappears when the batch that made it graduates, and
                it is almost impossible to search by course.
              </p>
              <p>
                <strong>NustVerse keeps every published resource attached to its
                real offering</strong> — course, term and instructor — so the
                paper from three semesters ago is still one search away.
              </p>

              <dl className={styles.catalogue}>
                {catalogue.map((row) => (
                  <div key={row.term} className={styles.catalogueRow}>
                    <dt>{row.term}</dt>
                    <dd>{row.detail}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <section className={styles.steps} aria-labelledby="steps-title">
          <div className="container">
            <div className={styles.sectionHead}>
              <h2 id="steps-title" className={styles.sectionTitle}>
                Find. Verify. Share.
              </h2>
              <p>
                Three steps between a course code and the material you need.
              </p>
            </div>

            <ol className={styles.stepGrid}>
              {steps.map((step) => (
                <li key={step.number} className={styles.stepCard}>
                  <span className={styles.stepNumber} aria-hidden="true">
                    {step.number}
                  </span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                  <Link className={styles.stepLink} href={step.href}>
                    {step.linkLabel} <span aria-hidden="true">→</span>
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={`${styles.cta} onDark`} aria-labelledby="cta-title">
          <div className={`container ${styles.ctaInner}`}>
            <div>
              <p className={styles.ctaEyebrow}>Start with a course code</p>
              <h2 id="cta-title" className={styles.ctaTitle}>
                The archive is only as good as what we pass on.
              </h2>
              <p className={styles.ctaBody}>
                Find what helped you last semester — or add the notes that will
                help the next batch.
              </p>
            </div>

            <div className={styles.ctaActions}>
              <Link className={styles.ctaPrimary} href="/browse">
                Browse materials
              </Link>
              <Link className={styles.ctaSecondary} href="/contribute">
                Share a resource <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
