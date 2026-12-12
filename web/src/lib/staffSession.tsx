"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useSession } from "./session";
import { staffApi, staffError, type StaffProfile } from "./staffApi";

/** Identity fields that /me/profile already returns, used by the header. */
export type AccountSummary = { display_name?: string; email?: string; email_verified?: boolean; avatar_url?: string | null };
type MeProfile = StaffProfile & AccountSummary;
type StaffSession = { profile?: StaffProfile; account?: AccountSummary; error?: string; refresh: () => void };
const StaffContext = createContext<StaffSession>({ refresh: () => undefined });

export function StaffSessionProvider({ children }: { children: ReactNode }) {
  const user = useSession();
  const [result, setResult] = useState<{ user: string; profile?: MeProfile; error?: string }>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    staffApi.profile(controller.signal).then(
      (profile) => { if (!controller.signal.aborted) setResult({ user, profile: profile as MeProfile }); },
      (error) => { if (!controller.signal.aborted) setResult({ user, error: staffError(error) }); },
    );
    return () => controller.abort();
  }, [user, version]);

  const profile = user && result?.user === user ? result.profile : undefined;
  return <StaffContext.Provider value={{
    profile,
    account: profile ? {
      display_name: profile.display_name, email: profile.email,
      email_verified: profile.email_verified, avatar_url: profile.avatar_url,
    } : undefined,
    error: user && result?.user === user ? result.error : undefined,
    refresh: () => setVersion((value) => value + 1),
  }}>{children}</StaffContext.Provider>;
}

export function useStaffSession() {
  return useContext(StaffContext);
}
