"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useSession } from "./session";
import { staffApi, staffError, type StaffProfile } from "./staffApi";

type StaffSession = { profile?: StaffProfile; error?: string; refresh: () => void };
const StaffContext = createContext<StaffSession>({ refresh: () => undefined });

export function StaffSessionProvider({ children }: { children: ReactNode }) {
  const user = useSession();
  const [result, setResult] = useState<{ user: string; profile?: StaffProfile; error?: string }>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    staffApi.profile(controller.signal).then(
      (profile) => { if (!controller.signal.aborted) setResult({ user, profile }); },
      (error) => { if (!controller.signal.aborted) setResult({ user, error: staffError(error) }); },
    );
    return () => controller.abort();
  }, [user, version]);

  return <StaffContext.Provider value={{
    profile: user && result?.user === user ? result.profile : undefined,
    error: user && result?.user === user ? result.error : undefined,
    refresh: () => setVersion((value) => value + 1),
  }}>{children}</StaffContext.Provider>;
}

export function useStaffSession() {
  return useContext(StaffContext);
}
