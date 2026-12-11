"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Logo } from "./Logo";
import { api, errorMessage, sessionUser } from "@/lib/api";
import { useSession } from "@/lib/session";
import formStyles from "@/components/ui/form.module.css";
import { site } from "@/lib/site";
import styles from "./SiteHeader.module.css";

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const user = useSession();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

  async function signOut() {
    setPending(true);
    setFailure("");
    try {
      await api.logout();
      if (!sessionUser()) router.replace("/");
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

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
              {user ? (
                <button className={`${styles.signIn} ${formStyles.button}`} type="button"
                  onClick={signOut} disabled={pending}>
                  Sign out
                </button>
              ) : (
                <Link className={styles.signIn} href={site.signIn.href}>{site.signIn.label}</Link>
              )}
            </li>
          </ul>
        </nav>
      </div>
      {failure ? <p className={`container ${formStyles.error}`} role="alert">{failure}</p> : null}
    </header>
  );
}
