"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { profileRequiredEvent, sessionUser, subscribeSession } from "./api";
import { authGateHref, type GateReason } from "./auth";
import styles from "@/components/ui/form.module.css";
import { Skeleton } from "@/components/ui/Skeleton";

export function useSession() {
  return useSyncExternalStore(subscribeSession, sessionUser, () => undefined);
}

export function Protected({ children, next, reason }: {
  children: ReactNode;
  next: string;
  reason?: GateReason;
}) {
  const user = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const gate = reason ? authGateHref(reason, next) : `/auth?next=${encodeURIComponent(next)}`;

  useEffect(() => {
    if (user === null) router.replace(gate);
  }, [gate, router, user]);

  useEffect(() => {
    if (pathname === "/profile") return;
    const redirect = () => router.replace(`/profile?next=${encodeURIComponent(next)}`);
    window.addEventListener(profileRequiredEvent, redirect);
    return () => window.removeEventListener(profileRequiredEvent, redirect);
  }, [next, pathname, router]);

  return user
    ? <div key={user} className={styles.protected}>{children}</div>
    : <Skeleton className={styles.gate} variant="cards" count={3}
      label={user === null ? "Opening sign in…" : "Checking your session…"} />;
}
