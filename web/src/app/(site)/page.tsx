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

// The resource types seeded in the catalogue (database/seed/catalogue.sql).
// The catalogue endpoint needs a signed-in student, so this list is static.
const resourceTypes = [
  { name: "Past papers", detail: "Midterm, final and quiz papers from earlier terms." },
  { name: "Lecture notes", detail: "Notes written for or during lectures." },
  { name: "Slides", detail: "Lecture slide decks." },
  { name: "Lab manuals", detail: "Lab handouts and manuals." },
  { name: "Assignments", detail: "Assignment statements and solutions." },
  { name: "Project reports", detail: "Course project reports and documentation." },
  { name: "Cheat sheets", detail: "Short revision summaries." },
] as const;

const exampleCourses = ["CS-344", "SE-315", "CS-212", "MATH-101"] as const;

export default function HomePage() {
  return (
    <>
      <section className={`${styles.intro} reveal`} aria-labelledby="hero-title">
        <div className={styles.inner}>
          <h1 id="hero-title" className={styles.title}>The NUST course archive</h1>
          <p className={styles.lead}>
            Past papers, notes and lab manuals from earlier batches, filed under
            the course code they were used in.
          </p>

          <form className={styles.search} action="/browse" method="get" role="search"
            aria-labelledby="search-label">
            <label id="search-label" htmlFor="q" className={styles.searchLabel}>
              Search the archive
            </label>
            <div className={styles.searchRow}>
              <SearchCombobox id="q" className={styles.searchInput}
                placeholder="Course code, title or instructor" />
              <button type="submit" className={styles.searchButton}>Search</button>
            </div>
            <p className={styles.examples}>
              For example{" "}
              {exampleCourses.map((code, index) => (
                <span key={code}>
                  <Link className={styles.code} href={`/browse?q=${encodeURIComponent(code)}`}>{code}</Link>
                  {index < exampleCourses.length - 1 ? ", " : "."}
                </span>
              ))}
            </p>
          </form>
        </div>
      </section>

      <section className={styles.about} aria-labelledby="about-title">
        <div className={styles.inner}>
          <div className={styles.columns}>
            <div className={styles.aboutText}>
              <h2 id="about-title" className={styles.heading}>About the archive</h2>
              <p>
                NustVerse is a student-run index of course material at NUST. Every
                upload is filed under its campus, school, course code, term and
                instructor, so material from one offering stays together.
              </p>
              <p>
                Uploads are scanned and reviewed by a moderator before they are
                published. Downloading needs a verified NUST email.
              </p>
              <ul className={styles.links} aria-label="Quick links">
                <li><Link href="/browse">Browse courses</Link></li>
                <li><Link href="/contribute">Upload material</Link></li>
                <li><Link href="/auth">Sign in</Link></li>
              </ul>
            </div>

            <div>
              <h2 className={styles.heading} id="types-title">What you will find</h2>
              <dl className={styles.types}>
                {resourceTypes.map((type) => (
                  <div key={type.name} className={styles.type}>
                    <dt>{type.name}</dt>
                    <dd>{type.detail}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </section>

      <div className={styles.photo}>
        <Image
          src={campusPhoto}
          alt="The NUST H-12 campus at sunset, with Jinnah Auditorium and the main office across the lawn."
          fill
          placeholder="blur"
          sizes="100vw"
          className={styles.photoImage}
        />
      </div>
    </>
  );
}
