"use client";

import { useEffect } from "react";
import { api, sessionUser, setSession, subscribeSession } from "@/lib/api";

/** True only on a local `next dev` server that has demo credentials in .env.development.local. */
export const devDemoEnabled = process.env.NODE_ENV === "development"
  && Boolean(process.env.NEXT_PUBLIC_DEV_DEMO_EMAIL && process.env.NEXT_PUBLIC_DEV_DEMO_PASSWORD);

const choiceKey = "nustverse.devDemoAs";
// Which demo account the current session belongs to, as "student:<user id>". Written only after a login succeeds.
const signedInKey = "nustverse.devDemoUser";

/** Demo sign-in is about to happen (local dev, not switched off by signing out). */
export function devDemoPending() {
  if (!devDemoEnabled || typeof window === "undefined") return false;
  const asked = new URLSearchParams(window.location.search).get("demo");
  if (asked === "student" || asked === "admin") return true;
  return localStorage.getItem(choiceKey) !== "off";
}

/**
 * Local preview helper: signs in a demo account so every screen can be viewed
 * without typing a password. ?demo=admin or ?demo=student picks the account.
 * Signing out switches demo mode off until one of those is used again.
 * Production builds drop this code because NODE_ENV is "production" there.
 */
export function DevDemoSession() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "development" || !devDemoEnabled) return;
    const asked = new URLSearchParams(window.location.search).get("demo");
    const stored = localStorage.getItem(choiceKey);
    if (stored === "off" && asked !== "admin" && asked !== "student") return;
    const previous = stored === "admin" ? "admin" : "student";
    const choice = asked === "admin" || asked === "student" ? asked : previous;
    localStorage.setItem(choiceKey, choice);

    // A real sign-out turns demo mode off, so it stays signed out. Our own
    // sign-out while switching accounts must not count, or the switch loops.
    let signedIn = Boolean(sessionUser());
    let switchingNow = false;
    const unsubscribe = subscribeSession(() => {
      const now = Boolean(sessionUser());
      if (signedIn && !now && !switchingNow) localStorage.setItem(choiceKey, "off");
      signedIn = now;
    });

    const admin = choice === "admin" && process.env.NEXT_PUBLIC_DEV_DEMO_ADMIN_EMAIL;
    const email = admin ? process.env.NEXT_PUBLIC_DEV_DEMO_ADMIN_EMAIL : process.env.NEXT_PUBLIC_DEV_DEMO_EMAIL;
    const password = admin ? process.env.NEXT_PUBLIC_DEV_DEMO_ADMIN_PASSWORD : process.env.NEXT_PUBLIC_DEV_DEMO_PASSWORD;
    // Only an explicit ?demo= switches, and only when the session is not already that account.
    // The stored choice alone is not enough: a login still retrying when the page reloaded leaves it ahead of the session.
    const current = sessionUser();
    const already = Boolean(current) && localStorage.getItem(signedInKey) === `${choice}:${current}`;
    const switching = (asked === "admin" || asked === "student") && Boolean(current) && !already;
    if (sessionUser() && !switching) return unsubscribe;
    switchingNow = switching;
    const start = switching && sessionUser() ? api.logout().catch(() => undefined) : Promise.resolve();
    // The local login is rate limited; retry a few times instead of leaving the page stuck.
    const login = (attempt: number): Promise<void> => api.login(email ?? "", password ?? "").then((session) => {
      setSession(session);
      localStorage.setItem(signedInKey, `${choice}:${session.user.id}`);
    }, (error: unknown) => {
      if (attempt >= 4) throw error;
      return new Promise((resolve) => setTimeout(resolve, 15000 * (attempt + 1))).then(() => login(attempt + 1));
    });
    start
      .then(() => login(0))
      .then(() => {
        switchingNow = false;
        // Drop ?demo= so a reload never starts another switch.
        const url = new URL(window.location.href);
        if (url.searchParams.has("demo")) {
          url.searchParams.delete("demo");
          window.history.replaceState(null, "", url.toString());
        }
        if (switching) window.location.reload();
      })
      .catch((error: unknown) => {
        console.error("Demo sign-in failed", error);
        localStorage.setItem(choiceKey, "off");
      });
    return unsubscribe;
  }, []);
  return null;
}
