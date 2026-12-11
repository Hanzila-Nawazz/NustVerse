import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import campusPhoto from "@/assets/nust-h12-campus.webp";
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
    linkLabel: "Browse courses",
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
    linkLabel: "Upload material",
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

const popularCourses = ["CS-344", "SE-315", "CS-212", "MATH-101"] as const;

export default function HomePage() {
  return (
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
            <h1 id="hero-title" className={styles.heroTitle}>
              Past papers, notes, and lab manuals organized by NUST course
              code.
            </h1>

            <p className={styles.heroLead}>
              Search verified material from previous batches by course,
              semester, or instructor, and upload your own notes for incoming
              students.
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
                  maxLength={200}
                  type="search"
                  placeholder="Search by course code, title, or instructor (e.g., CS-344, SE-315)..."
                  autoComplete="off"
                  spellCheck={false}
                  className={styles.searchInput}
                />
                <button type="submit" className={styles.searchButton}>
                  Search <span aria-hidden="true">→</span>
                </button>
              </div>
              <div className={styles.quickFilters}>
                <span className={styles.quickFiltersLabel}>Popular:</span>
                <ul className={styles.quickFilterList}>
                  {popularCourses.map((code, index) => (
                    <li key={code}>
                      {index > 0 ? (
                        <span className={styles.quickFilterSeparator} aria-hidden="true">
                          •
                        </span>
                      ) : null}
                      <Link href={`/browse?q=${encodeURIComponent(code)}`}>
                        {code}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </form>

            <ul className={styles.quickLinks} aria-label="Quick links">
              <li>
                <Link href="/browse">
                  Browse courses <span aria-hidden="true">→</span>
                </Link>
              </li>
              <li>
                <Link href="/contribute">
                  Upload material <span aria-hidden="true">→</span>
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
              Structured by campus, school, and course offering.
            </h2>

            <div className={styles.explainerBody}>
              <p>
                Most course files stay buried in WhatsApp threads and personal
                Google Drives until the batch graduates. NustVerse indexes every
                upload under its official course code, semester, and instructor
                so you can find it in seconds.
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
                How it works
              </h2>
              <p>Three steps to access or contribute course files.</p>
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
              <p className={styles.ctaEyebrow}>Contribute to the archive</p>
              <h2 id="cta-title" className={styles.ctaTitle}>
                Have past papers or clean lecture notes from last semester?
              </h2>
              <p className={styles.ctaBody}>
                Upload your files to help juniors preparing for mids and finals.
              </p>
            </div>

            <div className={styles.ctaActions}>
              <Link className={styles.ctaPrimary} href="/browse">
                Browse courses
              </Link>
              <Link className={styles.ctaSecondary} href="/contribute">
                Upload material <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </section>
    </main>
  );
}
