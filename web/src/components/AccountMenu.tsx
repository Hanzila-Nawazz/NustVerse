"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { AccountSummary } from "@/lib/staffSession";
import { Avatar } from "./ui/Avatar";
import styles from "./AccountMenu.module.css";

type MenuLink = { href: string; label: string };

type AccountMenuProps = {
  account?: AccountSummary;
  links: MenuLink[];
  staffLinks: MenuLink[];
  pending: boolean;
  onSignOut: () => void;
};

export function AccountMenu({ account, links, staffLinks, pending, onSignOut }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const name = account?.display_name?.trim() || "";
  const email = account?.email ?? "";

  // Close on a click or tap outside the menu.
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  // Move focus to the first item when the menu opens.
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);

  function items() {
    return [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
  }

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  }

  function onMenuKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    let next: number | undefined;
    if (event.key === "ArrowDown") next = (index + 1) % list.length;
    else if (event.key === "ArrowUp") next = (index - 1 + list.length) % list.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = list.length - 1;
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    } else if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    if (next === undefined) return;
    event.preventDefault();
    list[next]?.focus();
  }

  return (
    <div className={styles.root} ref={root}>
      <button ref={trigger} type="button" className={styles.trigger} data-explain="header.account" data-account-trigger
        aria-haspopup="menu" aria-expanded={open} aria-controls={menuId}
        aria-label={name ? `Account menu for ${name}` : "Account menu"}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}>
        <Avatar name={name} email={email} src={account?.avatar_url} size="md" />
        <svg className={styles.chevron} viewBox="0 0 12 8" aria-hidden="true">
          <path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>
      <div ref={menu} id={menuId} className={styles.menu} role="menu" aria-label="Account" data-open={open}
        hidden={!open} onKeyDown={onMenuKey}>
        <div className={styles.identity} data-explain="header.identity">
          <Avatar name={name} email={email} src={account?.avatar_url} size="lg" />
          <div className={styles.identityText}>
            <p className={styles.name}>{name || (account ? "Your account" : "Loading account")}</p>
            {email ? <p className={styles.email} title={email}>{email}</p> : null}
          </div>
        </div>
        <div className={styles.group} role="none">
          {links.map((link) => (
            <Link key={link.href} className={styles.item} data-explain={`nav.${link.href}`} href={link.href} role="menuitem" tabIndex={-1}
              onClick={() => close(false)}>
              {link.label}
            </Link>
          ))}
        </div>
        {staffLinks.length ? (
          <div className={styles.group} role="group" aria-label="Staff">
            <p className={styles.groupLabel} aria-hidden="true">Staff</p>
            {staffLinks.map((link) => (
              <Link key={link.href} className={styles.item} data-explain={`nav.${link.href}`} href={link.href} role="menuitem" tabIndex={-1}
                onClick={() => close(false)}>
                {link.label}
              </Link>
            ))}
          </div>
        ) : null}
        <div className={styles.group} role="none">
          <button type="button" className={`${styles.item} ${styles.signOut}`} data-explain="header.signOut" role="menuitem" tabIndex={-1}
            disabled={pending} onClick={() => { close(true); onSignOut(); }}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
