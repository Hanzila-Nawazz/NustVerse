import { SearchCombobox } from "@/components/browse/SearchCombobox";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import campusPhoto from "@/assets/nust-h12-campus.webp";
import { HeroScene } from "@/components/landing/HeroScene";
import { SignedInRedirect } from "@/components/landing/SignedInRedirect";
import { FileBadge } from "@/components/ui/FileBadge";
import { Icon } from "@/components/ui/Icon";
import { hueStyle } from "@/lib/school";
import { site } from "@/lib/site";
import styles from "./page.module.css";

export const metadata: Metadata = {
  description: site.description,
  alternates: { canonical: "/" },
};

// Schools and courses from the seed (database/seed/catalogue.sql). The
// catalogue endpoint needs a signed-in student, so this page is static.
const schools = [
  { abbr: "SEECS", name: "Electrical Engineering and Computer Science", courses: ["CS-212", "CS-250", "SE-315"] },
  { abbr: "SMME", name: "Mechanical and Manufacturing Engineering", courses: ["ME-111", "ME-211"] },
  { abbr: "NBS", name: "NUST Business School", courses: ["ACC-101", "MGT-101"] },
  { abbr: "SNS", name: "Natural Sciences", courses: ["MATH-121"] },
] as const;

const resourceTypes = [
  { name: "Past papers", detail: "Midterm, final and quiz papers from earlier terms.", format: "pdf" },
  { name: "Lecture notes", detail: "Notes written for or during lectures.", format: "docx" },
  { name: "Slides", detail: "Lecture slide decks.", format: "pptx" },
  { name: "Lab manuals", detail: "Lab handouts and manuals.", format: "pdf" },
  { name: "Assignments", detail: "Assignment statements and solutions.", format: "docx" },
  { name: "Project reports", detail: "Course project reports and documentation.", format: "zip" },
  { name: "Cheat sheets", detail: "Short revision summaries.", format: "png" },
] as const;

const exampleCourses = [
  { code: "CS-250", school: "SEECS" },
  { code: "SE-315", school: "SEECS" },
  { code: "MATH-121", school: "SNS" },
  { code: "ME-211", school: "SMME" },
] as const;

export default function HomePage() {
  return (
    <>
      <SignedInRedirect />
      <section className={styles.hero} aria-labelledby="hero-title">
        <div className={styles.heroInner}>
          <div className={styles.heroText}>
            <p className={`${styles.kicker} reveal`}>
              <Icon name="sparkle" size={16} /> Made by NUST students
            </p>
            <h1 id="hero-title" className={`${styles.title} reveal`} style={{ ["--i" as string]: 1 }}>
              Every past paper, <span className={styles.titleAccent}>one course code away.</span>
            </h1>
            <p className={`${styles.lead} reveal`} style={{ ["--i" as string]: 2 }}>
              Papers, notes, slides and lab manuals from earlier batches, filed under
              the course they were used in.
            </p>

            <form className={`${styles.search} reveal`} style={{ ["--i" as string]: 3 }} action="/browse" method="get"
              role="search" aria-labelledby="search-label">
              <label id="search-label" htmlFor="q" className="srOnly">Search the archive</label>
              <div className={styles.searchRow}>
                <Icon name="search" className={styles.searchIcon} />
                <SearchCombobox id="q" className={styles.searchInput} placeholder="Course code, title or instructor" />
                <button type="submit" className={styles.searchButton}>Search</button>
              </div>
            </form>
            <div className={`${styles.examples} reveal`} style={{ ["--i" as string]: 4 }}>
              <span id="examples-label">Try</span>
              <ul aria-labelledby="examples-label" className={styles.chips}>
                {exampleCourses.map((course) => (
                  <li key={course.code}>
                    <Link className={`${styles.chip} hue`} style={hueStyle(course.school)}
                      href={`/browse?q=${encodeURIComponent(course.code)}`}>{course.code}</Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className={styles.heroArt}>
            <HeroScene />
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="schools-title">
        <div className={styles.inner}>
          <div className={styles.sectionHead} data-reveal>
            <h2 id="schools-title" className={styles.heading}>Find your school</h2>
            <p className={styles.sectionLead}>Each school has its own colour across the archive, so you can spot your courses fast.</p>
          </div>
          <ul className={styles.schools} data-reveal-group>
            {schools.map((school) => (
              <li key={school.abbr} className={`${styles.school} hue`} style={hueStyle(school.abbr)} data-reveal>
                <span className={styles.schoolAbbr}>{school.abbr}</span>
                <span className={styles.schoolName}>{school.name}</span>
                <span className={styles.schoolCourses}>
                  {school.courses.map((code) => (
                    <Link key={code} href={`/browse?q=${encodeURIComponent(code)}`} className={styles.schoolCourse}>{code}</Link>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="types-title">
        <div className={styles.inner}>
          <div className={styles.sectionHead} data-reveal>
            <h2 id="types-title" className={styles.heading}>What you will find</h2>
            <p className={styles.sectionLead}>Seven kinds of material, each one tagged with its course, term and instructor.</p>
          </div>
          <dl className={styles.types} data-reveal-group>
            {resourceTypes.map((type) => (
              <div key={type.name} className={styles.type} data-reveal>
                <FileBadge format={type.format} />
                <div>
                  <dt>{type.name}</dt>
                  <dd>{type.detail}</dd>
                </div>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="about-title">
        <div className={styles.inner}>
          <div className={styles.about} data-reveal>
            <div className={styles.aboutText}>
              <h2 id="about-title" className={styles.heading}>Run by students, checked by moderators</h2>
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
                <li><Link className={styles.linkPrimary} href="/browse">Browse courses <Icon name="arrow" size={18} /></Link></li>
                <li><Link className={styles.linkSecondary} href="/contribute">Upload material</Link></li>
                <li><Link className={styles.linkSecondary} href="/auth">Sign in</Link></li>
              </ul>
            </div>
            <div className={styles.photo}>
              <Image
                src={campusPhoto}
                alt="The NUST H-12 campus at sunset, with Jinnah Auditorium and the main office across the lawn."
                fill
                placeholder="blur"
                sizes="(min-width: 960px) 50vw, 100vw"
                className={styles.photoImage}
              />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
