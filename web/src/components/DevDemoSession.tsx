"use client";

import { useEffect } from "react";
import { api, sessionUser, setSession } from "@/lib/api";

/** True only on a local `next dev` server that has demo credentials in .env.development.local. */
export const devDemoEnabled = process.env.NODE_ENV === "development"
  && Boolean(process.env.NEXT_PUBLIC_DEV_DEMO_EMAIL && process.env.NEXT_PUBLIC_DEV_DEMO_PASSWORD);

const choiceKey = "nustverse.devDemoAs";

/**
 * Local preview helper: signs in a demo account on first page load so every
 * screen can be viewed without typing a password. Add ?demo=admin or
 * ?demo=student to any URL to switch accounts. Production builds drop this
 * code because NODE_ENV is "production" there. Signing out lasts until reload.
 */
export function DevDemoSession() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "development" || !devDemoEnabled) return;
    const asked = new URLSearchParams(window.location.search).get("demo");
    const previous = localStorage.getItem(choiceKey) ?? "student";
    const choice = asked === "admin" || asked === "student" ? asked : previous;
    localStorage.setItem(choiceKey, choice);
    const admin = choice === "admin" && process.env.NEXT_PUBLIC_DEV_DEMO_ADMIN_EMAIL;
    const email = admin ? process.env.NEXT_PUBLIC_DEV_DEMO_ADMIN_EMAIL : process.env.NEXT_PUBLIC_DEV_DEMO_EMAIL;
    const password = admin ? process.env.NEXT_PUBLIC_DEV_DEMO_ADMIN_PASSWORD : process.env.NEXT_PUBLIC_DEV_DEMO_PASSWORD;
    const switching = choice !== previous;
    if (sessionUser() && !switching) return;
    const start = switching && sessionUser() ? api.logout().catch(() => undefined) : Promise.resolve();
    // The local login is rate limited; retry a few times instead of leaving the page stuck.
    const login = (attempt: number): Promise<void> => api.login(email ?? "", password ?? "").then(setSession, (error: unknown) => {
      if (attempt >= 4) throw error;
      return new Promise((resolve) => setTimeout(resolve, 15000 * (attempt + 1))).then(() => login(attempt + 1));
    });
    start
      .then(() => login(0))
      .then(() => { if (switching) window.location.reload(); })
      .catch((error: unknown) => console.error("Demo sign-in failed", error));
  }, []);
  return null;
}
