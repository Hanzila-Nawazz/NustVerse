"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Logo";
import { site } from "@/lib/site";
import styles from "./SiteHeader.module.css";

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className={styles.header}>
      <div className={styles.accent} aria-hidden="true" />
      <div className={`container ${styles.inner}`}>
        <Link className={styles.brand} href="/">
          <Logo />
          <span className={styles.brandText}>
            <span className={styles.brandName}>{site.name}</span>
            <span className={styles.brandMeta}>{site.tagline}</span>
          </span>
        </Link>

        <nav className={styles.nav} aria-label="Primary">
          <ul className={styles.navList}>
            {site.nav.map((item) => (
              <li key={item.href}>
                <Link
                  className={styles.navLink}
                  href={item.href}
                  aria-current={isActive(pathname, item.href) ? "page" : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
            <li className={styles.signInItem}>
              <Link className={styles.signIn} href={site.signIn.href}>
                {site.signIn.label}
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
