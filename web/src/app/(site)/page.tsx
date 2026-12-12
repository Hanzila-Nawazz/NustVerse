import { SearchCombobox } from "@/components/browse/SearchCombobox";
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
    icon: "M4 5h16v4H4zM4 11h10v4H4zM4 17h7v3H4z",
  },
  {
    term: "Checks",
    detail:
      "File signatures, malware scans, duplicate detection and content screening.",
    icon: "M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5",
  },
  {
    term: "Access",
    detail:
      "Verified NUST students, with signed download links that expire quickly.",
    icon: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5zM12 15v2.5",
  },
] as const;

const proof = ["Verified NUST students only", "Free for students", "Reviewed before publication"] as const;

const popularCourses = ["CS-344", "SE-315", "CS-212", "MATH-101"] as const;

export default function HomePage() {
  return (
    <>
        <section className={`${styles.hero} onDark`} aria-labelledby="hero-title">
          <div className={styles.heroGlow} aria-hidden="true" />
          <div className={`container ${styles.heroInner}`}>
            <div className={`${styles.heroCopy} stagger`}>
              <p className={styles.heroEyebrow}>
                <span className={styles.heroDot} aria-hidden="true" />
                {site.tagline}
              </p>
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
                  <svg className={styles.searchIcon} viewBox="0 0 20 20" aria-hidden="true">
                    <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M13.2 13.2 17 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                  <SearchCombobox id="q" className={styles.searchInput}
                    placeholder="Course code, title, or instructor (e.g., CS-344)" />
                  <button type="submit" className={styles.searchButton}>
                    Search <span aria-hidden="true">→</span>
                  </button>
                </div>
                <div className={styles.quickFilters}>
                  <span className={styles.quickFiltersLabel}>Popular:</span>
                  <ul className={styles.quickFilterList}>
                    {popularCourses.map((code) => (
                      <li key={code}>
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
                  <Link className={styles.quickPrimary} href="/browse">
                    Browse courses <span aria-hidden="true">→</span>
                  </Link>
                </li>
                <li>
                  <Link className={styles.quickSecondary} href="/contribute">
                    Upload material
                  </Link>
                </li>
                <li>
                  <Link className={styles.quickText} href="/auth">
                    Sign in <span aria-hidden="true">→</span>
                  </Link>
                </li>
              </ul>
            </div>

            <div className={`${styles.heroVisual} reveal`} style={{ ["--i" as string]: 2 }}>
              <div className={styles.heroFrame}>
                <Image
                  src={campusPhoto}
                  alt="The NUST H-12 campus at sunset, with Jinnah Auditorium and the main office across the lawn."
                  fill
                  priority
                  placeholder="blur"
                  sizes="(min-width: 1024px) 46vw, 100vw"
                  className={styles.heroImage}
                />
              </div>
              <div className={`${styles.floatCard} ${styles.floatTop}`} aria-hidden="true">
                <span className={styles.floatIcon}>✓</span>
                <span>
                  <strong>Reviewed</strong>
                  <small>Before publication</small>
                </span>
              </div>
              <div className={`${styles.floatCard} ${styles.floatBottom}`} aria-hidden="true">
                <span className={styles.floatCode}>CS-344</span>
                <span>
                  <strong>Past papers</strong>
                  <small>Tied to the offering</small>
                </span>
              </div>
            </div>
          </div>

          <div className={`container ${styles.proofWrap}`}>
            <ul className={styles.proofList}>
              {proof.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </div>
        </section>

        <section className={styles.explainer} aria-labelledby="why-title">
          <div className="container">
            <div className={styles.sectionHead}>
              <div>
                <p className={styles.eyebrow}>Why NustVerse</p>
                <h2 id="why-title" className={styles.sectionTitle}>
                  Structured by campus, school, and course offering.
                </h2>
              </div>
              <p className={styles.sectionLead}>
                Most course files stay buried in WhatsApp threads and personal
                Google Drives until the batch graduates. NustVerse indexes every
                upload under its official course code, semester, and instructor
                so you can find it in seconds.
              </p>
            </div>

            <dl className={`${styles.featureGrid} stagger`}>
              {catalogue.map((row) => (
                <div key={row.term} className={styles.featureCard}>
                  <span className={styles.featureIcon} aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      <path d={row.icon} fill="none" stroke="currentColor" strokeWidth="1.7"
                        strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <dt>{row.term}</dt>
                  <dd>{row.detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className={styles.steps} aria-labelledby="steps-title">
          <div className="container">
            <div className={styles.sectionHead}>
              <div>
                <p className={styles.eyebrow}>Getting started</p>
                <h2 id="steps-title" className={styles.sectionTitle}>
                  How it works
                </h2>
              </div>
              <p className={styles.sectionLead}>Three steps to access or contribute course files.</p>
            </div>

            <ol className={`${styles.stepGrid} stagger`}>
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

        <section className={styles.popular} aria-labelledby="popular-title">
          <div className="container">
            <div className={styles.sectionHead}>
              <div>
                <p className={styles.eyebrow}>Start here</p>
                <h2 id="popular-title" className={styles.sectionTitle}>Popular course codes</h2>
              </div>
              <Link className={styles.sectionLink} href="/browse">
                See the full archive <span aria-hidden="true">→</span>
              </Link>
            </div>
            <ul className={`${styles.popularGrid} stagger`}>
              {popularCourses.map((code) => (
                <li key={code}>
                  <Link className={styles.popularCard} href={`/browse?q=${encodeURIComponent(code)}`}>
                    <span className={styles.popularCode}>{code}</span>
                    <span className={styles.popularHint}>Search papers and notes</span>
                    <span className={styles.popularArrow} aria-hidden="true">→</span>
                  </Link>
                </li>
              ))}
            </ul>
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
    </>
  );
}
