import Link from "next/link";
import { Logo } from "./Logo";
import { site } from "@/lib/site";
import styles from "./SiteFooter.module.css";

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className={`${styles.footer} onDark`}>
      <div className="container">
        <div className={styles.grid}>
          <div className={styles.about}>
            <Link className={styles.brand} href="/">
              <Logo size={30} />
              <span className={styles.brandName}>{site.name}</span>
            </Link>
            <p className={styles.blurb}>
              A student-built archive of NUST course files. Browse by course
              code, or upload notes for the batch after yours.
            </p>
          </div>

          <nav className={styles.column} aria-label="Footer">
            <h2 className={styles.heading}>Explore</h2>
            <ul className={styles.list}>
              <li>
                <Link href="/browse">Browse courses</Link>
              </li>
              <li>
                <Link href="/contribute">Upload material</Link>
              </li>
              <li>
                <Link href="/auth">Sign in</Link>
              </li>
              <li>
                <Link href="/profile">Your profile</Link>
              </li>
            </ul>
          </nav>

          <div className={styles.column}>
            <h2 className={styles.heading}>Project</h2>
            <ul className={styles.list}>
              <li>
                <a href={site.repo}>GitHub repository</a>
              </li>
              <li>
                <a href={site.apiDocs}>API documentation</a>
              </li>
            </ul>
          </div>
        </div>

        <div className={styles.bottom}>
          <p>
            © {year} {site.name} · Student-built for NUST
          </p>
          <p>
            Campus photograph:{" "}
            <a href="https://nust.edu.pk">NUST</a>
          </p>
        </div>
      </div>
    </footer>
  );
}
