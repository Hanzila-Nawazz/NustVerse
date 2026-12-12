"use client";

import Link from "next/link";
import { can } from "@/lib/permissions";
import { useSession } from "@/lib/session";
import { useStaffSession } from "@/lib/staffSession";
import { site } from "@/lib/site";
import styles from "./SiteFooter.module.css";

export function SiteFooter() {
  const year = new Date().getFullYear();
  const user = useSession();
  const { permissions } = useStaffSession();
  const canUpload = !permissions || can(permissions, "upload", "edit");

  return (
    <footer className={styles.footer}>
      <div className={`container ${styles.row}`}>
        <p className={styles.copy} data-explain="footer.copy">© {year} {site.name} · Student-built for NUST</p>
        <nav aria-label="Footer">
          <ul className={styles.links}>
            <li><Link data-explain="footer.schools" href={site.schools.href}>{site.schools.label}</Link></li>
            {user ? <li><Link data-explain="footer.browse" href="/browse">Browse</Link></li> : null}
            {user && canUpload ? <li><Link data-explain="footer.upload" href="/contribute">Upload</Link></li> : null}
            <li><Link data-explain="footer.docs" href={site.docs.href}>{site.docs.label}</Link></li>
            <li><a data-explain="footer.github" href={site.repo}>GitHub</a></li>
            <li><a data-explain="footer.api" href={site.apiDocs}>API</a></li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
