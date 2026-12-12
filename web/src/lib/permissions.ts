import type { ModuleAccess, MyPermissions, RoleModule, RoleSummary } from "./api-types";
import type { StaffArea, StaffProfile } from "./staffApi";

export type ModuleAction = keyof ModuleAccess;
const modules: RoleModule[] = ["browse", "upload", "review", "catalogue", "users", "settings"];
const none: ModuleAccess = { view: false, edit: false, remove: false };
const full: ModuleAccess = { view: true, edit: true, remove: true };

/**
 * Access from built-in roles only. Used when GET /me/permissions is unavailable (older API),
 * so the client behaves exactly as before custom roles existed.
 */
export function builtInPermissions(profile: StaffProfile): MyPermissions {
  const isAdmin = profile.roles.includes("administrator");
  const isModerator = profile.roles.includes("moderator");
  const entries = modules.map((key): [RoleModule, ModuleAccess] => {
    if (isAdmin) return [key, full];
    if (key === "browse" || key === "upload") return [key, full];
    if (key === "review" && isModerator) return [key, { view: true, edit: true, remove: false }];
    return [key, none];
  });
  return { is_admin: isAdmin, is_moderator: isModerator, has_custom_role: false, modules: Object.fromEntries(entries) as MyPermissions["modules"] };
}

export function can(permissions: MyPermissions | undefined, key: RoleModule, action: ModuleAction = "view") {
  return !!permissions?.modules[key]?.[action];
}

/** Modules that open the admin area. Review alone opens the review area. */
export const adminModules: RoleModule[] = ["catalogue", "users", "settings"];

export function canOpen(profile: StaffProfile | undefined, permissions: MyPermissions | undefined, area: StaffArea) {
  if (!profile || profile.is_suspended || !permissions) return false;
  if (permissions.is_admin) return true;
  return area === "review" ? can(permissions, "review") : adminModules.some((key) => can(permissions, key));
}

/** Admin section to permission module, matching the API's central check. */
export const sectionModules: Record<string, RoleModule> = {
  overview: "settings",
  campuses: "catalogue", schools: "catalogue", programmes: "catalogue", courses: "catalogue", offerings: "catalogue",
  instructors: "catalogue", terms: "catalogue", tags: "catalogue", "resource-types": "catalogue", domains: "catalogue",
  "no-result-queries": "catalogue",
  users: "users", roles: "users", support: "users", suspensions: "users",
  escalated: "review", hidden: "review",
  settings: "settings", audit: "settings",
};

export function canSeeSection(permissions: MyPermissions | undefined, section: string) {
  if (permissions?.is_admin) return true;
  const key = sectionModules[section];
  return !!key && can(permissions, key);
}

/** Codes of roles that may hold moderator scopes: the built-in moderator and any role with review view or edit. */
export function reviewRoleCodes(roles: RoleSummary[] = []) {
  return new Set(["moderator", ...roles.filter((role) => role.permissions.some((row) =>
    row.module === "review" && (row.can_view || row.can_edit))).map((role) => role.code)]);
}
