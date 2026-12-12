import Link from "next/link";
import { site } from "@/lib/site";
import styles from "./SiteFooter.module.css";

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className={styles.footer}>
      <div className={`container ${styles.row}`}>
        <p className={styles.copy}>© {year} {site.name} · Student-built for NUST</p>
        <nav aria-label="Footer">
          <ul className={styles.links}>
            <li><Link href="/browse">Browse</Link></li>
            <li><Link href="/contribute">Upload</Link></li>
            <li><a href={site.repo}>GitHub</a></li>
            <li><a href={site.apiDocs}>API</a></li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
