"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { HeaderNotifications } from "./profile/HeaderNotifications";
import { Logo } from "./Logo";
import { api, errorMessage, sessionUser } from "@/lib/api";
import { hasStaffAccess } from "@/lib/staffApi";
import { useStaffSession } from "@/lib/staffSession";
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
  const { profile } = useStaffSession();
  const nav = [
    ...site.nav,
    ...(hasStaffAccess(profile, "review") ? [{ href: "/review", label: "Review" }] : []),
    ...(hasStaffAccess(profile, "admin") ? [{ href: "/admin", label: "Admin" }] : []),
  ];
  const menuButton = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

  function closeMenu() {
    if (!menuOpen) return;
    setMenuOpen(false);
    menuButton.current?.focus();
  }

  async function signOut() {
    setPending(true);
    setFailure("");
    try {
      await api.logout();
      if (!sessionUser()) {
        closeMenu();
        router.replace("/");
      }
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <header className={styles.header} onKeyDown={(event) => {
      if (event.key !== "Escape" || !menuOpen || !menuButton.current?.getClientRects().length) return;
      event.preventDefault();
      closeMenu();
    }}>
      <div className={styles.accent} aria-hidden="true" />
      <div className={`container ${styles.inner}`}>
        <Link className={styles.brand} href="/" onClick={closeMenu}>
          <Logo />
          <span className={styles.brandText}>
            <span className={styles.brandName}>{site.name}</span>
            <span className={styles.brandMeta}>{site.tagline}</span>
          </span>
        </Link>

        <button ref={menuButton} type="button" className={styles.menuButton}
          aria-expanded={menuOpen} aria-controls="primary-navigation"
          onClick={() => setMenuOpen((open) => !open)}>
          Menu
        </button>

        <nav id="primary-navigation" className={styles.nav} aria-label="Primary" data-open={menuOpen}>
          <ul className={styles.navList}>
            {nav.map((item) => (
              <li key={item.href}>
                <Link
                  className={styles.navLink}
                  href={item.href}
                  onClick={closeMenu}
                  aria-current={isActive(pathname, item.href) ? "page" : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
            {user ? <li><HeaderNotifications key={user} path={pathname} closeMenu={closeMenu} /></li> : null}
            <li className={styles.signInItem}>
              {user ? (
                <button className={`${styles.signIn} ${formStyles.button}`} type="button"
                  onClick={signOut} disabled={pending}>
                  Sign out
                </button>
              ) : (
                <Link className={styles.signIn} href={site.signIn.href} onClick={closeMenu}
                  aria-current={isActive(pathname, site.signIn.href) ? "page" : undefined}>
                  {site.signIn.label}
                </Link>
              )}
            </li>
          </ul>
        </nav>
      </div>
      {failure ? <p className={`container ${formStyles.error}`} role="alert">{failure}</p> : null}
    </header>
  );
}
