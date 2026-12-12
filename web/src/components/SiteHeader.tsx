"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { HeaderNotifications } from "./profile/HeaderNotifications";
import { AccountMenu } from "./AccountMenu";
import { FocusMode } from "./focus/FocusMode";
import { Logo } from "./Logo";
import { api, errorMessage, sessionEndedEvent, sessionUser } from "@/lib/api";
import { can, canOpen } from "@/lib/permissions";
import { useStaffSession } from "@/lib/staffSession";
import { useSession } from "@/lib/session";
import formStyles from "@/components/ui/form.module.css";
import { site } from "@/lib/site";
import styles from "./SiteHeader.module.css";

// Shown in the mobile drawer; the avatar menu covers them on wide screens.
const accountLinks = [
  { href: "/notifications", label: "Notifications" },
  { href: "/profile", label: "Profile" },
  { href: "/settings", label: "Settings" },
];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const session = useSession();
  // An emailed link acts on the account it was sent to, so that page never shows who is signed in here.
  const onVerifyPage = pathname.startsWith("/verify");
  const user = onVerifyPage ? null : session;
  const { profile, permissions, account } = useStaffSession();
  const canReview = Boolean(user) && canOpen(profile, permissions, "review");
  const canAdmin = Boolean(user) && canOpen(profile, permissions, "admin");
  // Upload hides once permissions say this account cannot upload.
  const canUpload = !permissions || can(permissions, "upload", "edit");
  // Browse and Upload need a NUST sign-in, so signed-out visitors only get the school list.
  const nav = [
    ...(user ? [{ href: "/dashboard", label: "Dashboard" }] : []),
    ...(user ? site.nav.filter((item) => canUpload || item.href !== "/contribute") : []),
    site.schools,
    // Signed-in people find the docs in the footer; the top bar is for their work.
    ...(user ? [] : [site.docs]),
    ...(canReview ? [{ href: "/review", label: "Review" }] : []),
    ...(canAdmin ? [{ href: "/admin", label: "Admin" }] : []),
  ];
  const menuButton = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  // The sign-in page is the form itself, so it needs no Sign in button.
  const onAuthPage = pathname.startsWith("/auth") || onVerifyPage;
  const showSearch = pathname !== "/" && !onVerifyPage && !pathname.startsWith("/browse") && !pathname.startsWith("/auth") &&
    !pathname.startsWith("/dashboard");

  // Lock page scroll behind the mobile drawer.
  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [menuOpen]);

  // Public pages have no sign-in gate, so the header opens sign in when the session was ended elsewhere.
  useEffect(() => {
    const open = () => {
      if (!onAuthPage) router.replace(`/auth?next=${encodeURIComponent(pathname)}`);
    };
    window.addEventListener(sessionEndedEvent, open);
    return () => window.removeEventListener(sessionEndedEvent, open);
  }, [onAuthPage, pathname, router]);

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
      <div className={`container ${styles.inner}`}>
        <Link className={styles.brand} data-explain="header.brand" href="/" onClick={closeMenu}>
          <Logo />
          <span className={styles.brandText}>
            <span className={styles.brandName}>{site.name}</span>
            <span className={styles.brandMeta}>{site.tagline}</span>
          </span>
        </Link>

        <nav id="primary-navigation" className={styles.nav} aria-label="Primary" data-open={menuOpen}>
          <ul className={styles.navList}>
            {nav.map((item) => (
              <li key={item.href}>
                <Link
                  className={styles.navLink}
                  data-explain={`nav.${item.href}`}
                  href={item.href}
                  onClick={closeMenu}
                  aria-current={isActive(pathname, item.href) ? "page" : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
            {user ? accountLinks.map((item) => (
              <li key={item.href} className={styles.drawerOnly}>
                <Link className={styles.navLink} data-explain={`nav.${item.href}`} href={item.href} onClick={closeMenu}
                  aria-current={isActive(pathname, item.href) ? "page" : undefined}>
                  {item.label}
                </Link>
              </li>
            )) : onAuthPage ? null : (
              <li className={styles.drawerOnly}>
                <Link className={styles.navLink} data-explain="header.signIn" href={site.signIn.href} onClick={closeMenu}
                  aria-current={isActive(pathname, site.signIn.href) ? "page" : undefined}>
                  {site.signIn.label}
                </Link>
              </li>
            )}
          </ul>
        </nav>
        {menuOpen ? <div className={styles.backdrop} aria-hidden="true" onClick={closeMenu} /> : null}

        <div className={styles.tools}>
          {showSearch ? (
            <form className={styles.search} data-explain="header.search" action="/browse" method="get" role="search" aria-label="Search the archive">
              <svg className={styles.searchIcon} viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M13.2 13.2 17 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <input className={styles.searchInput} type="search" name="q" maxLength={200}
                placeholder="Search courses" aria-label="Search by course code, title, or instructor" />
            </form>
          ) : null}
          <FocusMode />
          {user ? <HeaderNotifications key={user} path={pathname} closeMenu={closeMenu} /> : null}
          {user ? (
            <AccountMenu account={account} pending={pending} onSignOut={() => void signOut()}
              links={[
                { href: "/profile", label: "Profile" },
                { href: "/settings", label: "Settings" },
              ]}
              staffLinks={[
                ...(canReview ? [{ href: "/review", label: "Review queue" }] : []),
                ...(canAdmin ? [{ href: "/admin", label: "Administration" }] : []),
              ]} />
          ) : onAuthPage ? null : (
            <Link className={`${formStyles.button} ${formStyles.primary} ${styles.signIn}`} data-explain="header.signIn" href={site.signIn.href}>
              {site.signIn.label}
            </Link>
          )}
          <button ref={menuButton} type="button" className={styles.menuButton} data-explain="header.menu" data-drawer-trigger
            aria-expanded={menuOpen} aria-controls="primary-navigation"
            onClick={() => setMenuOpen((open) => !open)}>
            <span className={styles.burger} aria-hidden="true"><span /><span /><span /></span>
            <span className="srOnly">Menu</span>
          </button>
        </div>
      </div>
      {failure ? <p className={`container ${formStyles.error}`} data-explain="header.error" role="alert">{failure}</p> : null}
    </header>
  );
}
