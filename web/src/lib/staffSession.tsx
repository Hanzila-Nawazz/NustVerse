"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { MyPermissions, RoleModule } from "./api-types";
import { builtInPermissions, can, type ModuleAction } from "./permissions";
import { useSession } from "./session";
import { staffApi, staffError, type StaffProfile } from "./staffApi";

/** Identity fields that /me/profile already returns, used by the header. */
export type AccountSummary = { display_name?: string; email?: string; email_verified?: boolean; avatar_url?: string | null };
type MeProfile = StaffProfile & AccountSummary;
type StaffSession = { profile?: StaffProfile; permissions?: MyPermissions; account?: AccountSummary; error?: string; refresh: () => void };
const StaffContext = createContext<StaffSession>({ refresh: () => undefined });

export function StaffSessionProvider({ children }: { children: ReactNode }) {
  const user = useSession();
  const [result, setResult] = useState<{ user: string; profile?: MeProfile; permissions?: MyPermissions; error?: string }>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    // Effective permissions come from the API. An older API without /me/permissions falls back to built-in roles.
    Promise.all([
      staffApi.profile(controller.signal),
      staffApi.permissions(controller.signal).catch(() => undefined),
    ]).then(
      ([profile, permissions]) => {
        if (!controller.signal.aborted) {
          setResult({ user, profile: profile as MeProfile, permissions: permissions ?? builtInPermissions(profile) });
        }
      },
      (error) => { if (!controller.signal.aborted) setResult({ user, error: staffError(error) }); },
    );
    return () => controller.abort();
  }, [user, version]);

  const current = user && result?.user === user ? result : undefined;
  const profile = current?.profile;
  return <StaffContext.Provider value={{
    profile,
    permissions: current?.permissions,
    account: profile ? {
      display_name: profile.display_name, email: profile.email,
      email_verified: profile.email_verified, avatar_url: profile.avatar_url,
    } : undefined,
    error: current?.error,
    refresh: () => setVersion((value) => value + 1),
  }}>{children}</StaffContext.Provider>;
}

export function useStaffSession() {
  return useContext(StaffContext);
}

/** Effective permissions for the signed-in user; undefined while loading or signed out. */
export function usePermissions() {
  return useContext(StaffContext).permissions;
}

/**
 * True unless loaded permissions deny the action. Signed-out and still-loading states stay permissive
 * so ordinary students see no flicker; the API enforces the same rule with 403.
 */
export function useAllowed(area: RoleModule, action: ModuleAction = "view") {
  const permissions = usePermissions();
  return !permissions || can(permissions, area, action);
}

/** Renders children only when the signed-in user may perform the action (see useAllowed). */
export function IfAllowed({ area, action = "view", children }: { area: RoleModule; action?: ModuleAction; children: ReactNode }) {
  return useAllowed(area, action) ? <>{children}</> : null;
}
