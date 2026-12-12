import type { RoleModule, RolePermission } from "./api-types";

export type PermissionAction = "can_view" | "can_edit" | "can_remove";

/** Grid rows in display order. */
export const roleModules: { module: RoleModule; label: string }[] = [
  { module: "browse", label: "Browse and download" },
  { module: "upload", label: "Upload" },
  { module: "review", label: "Review queue" },
  { module: "catalogue", label: "Catalogue" },
  { module: "users", label: "Users and roles" },
  { module: "settings", label: "Settings" },
];

export const permissionActions: { key: PermissionAction; label: string }[] = [
  { key: "can_view", label: "View" },
  { key: "can_edit", label: "Add/Edit" },
  { key: "can_remove", label: "Remove" },
];

/** One row per module, filled from the saved rows; missing modules start off. */
export function permissionGrid(saved: RolePermission[] = [], value = false): RolePermission[] {
  return roleModules.map(({ module }) => {
    const row = saved.find((item) => item.module === module);
    return row ? { ...row } : { module, can_view: value, can_edit: value, can_remove: value };
  });
}

export function setAllPermissions(value: boolean) {
  return permissionGrid([], value);
}

/** Number of switched-on cells across the grid. */
export function countPermissions(rows: RolePermission[]) {
  return rows.reduce((total, row) => total + permissionActions.filter(({ key }) => row[key]).length, 0);
}

/** Rows sent to the API: only modules with at least one permission. */
export function grantedPermissions(rows: RolePermission[]) {
  return rows.filter((row) => row.can_view || row.can_edit || row.can_remove);
}
