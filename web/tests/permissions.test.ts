import { describe, expect, it } from "vitest";
import type { MyPermissions, RoleSummary } from "../src/lib/api-types";
import { builtInPermissions, can, canOpen, canSeeSection, reviewRoleCodes } from "../src/lib/permissions";

const profile = (roles: string[], is_suspended = false) => ({ roles, is_suspended });
const off = { view: false, edit: false, remove: false };
const custom: MyPermissions = {
  is_admin: false, is_moderator: false, has_custom_role: true,
  modules: { browse: { view: true, edit: false, remove: false }, upload: off, review: off,
    catalogue: { view: true, edit: true, remove: false }, users: off, settings: off },
};

describe("permission fallback", () => {
  it("derives today's behaviour from built-in roles", () => {
    const student = builtInPermissions(profile(["student"]));
    expect(can(student, "upload", "edit")).toBe(true);
    expect(can(student, "browse", "remove")).toBe(true);
    expect(can(student, "review")).toBe(false);
    expect(canOpen(profile(["student"]), student, "admin")).toBe(false);
    const moderator = builtInPermissions(profile(["student", "moderator"]));
    expect(canOpen(profile(["student", "moderator"]), moderator, "review")).toBe(true);
    expect(canOpen(profile(["student", "moderator"]), moderator, "admin")).toBe(false);
    const admin = builtInPermissions(profile(["student", "administrator"]));
    expect(admin.is_admin && can(admin, "settings", "remove")).toBe(true);
    expect(canOpen(profile(["student", "administrator"], true), admin, "admin")).toBe(false);
  });
});

describe("custom role gating", () => {
  it("opens the admin area with only the granted sections", () => {
    const user = profile(["student", "catalogue-editor"]);
    expect(canOpen(user, custom, "admin")).toBe(true);
    expect(canOpen(user, custom, "review")).toBe(false);
    expect(canSeeSection(custom, "courses")).toBe(true);
    expect(canSeeSection(custom, "no-result-queries")).toBe(true);
    expect(canSeeSection(custom, "users")).toBe(false);
    expect(canSeeSection(custom, "overview")).toBe(false);
    expect(canSeeSection(custom, "hidden")).toBe(false);
    expect(can(custom, "catalogue", "remove")).toBe(false);
    expect(can(custom, "upload", "edit")).toBe(false);
    expect(can(custom, "browse", "edit")).toBe(false);
    expect(canOpen(user, undefined, "admin")).toBe(false);
  });
  it("lists roles that can hold review scopes", () => {
    const role = (code: string, review: boolean): RoleSummary => ({ code, name: code, is_system: false, user_count: 0,
      permissions: review ? [{ module: "review", can_view: true, can_edit: false, can_remove: false }] : [] });
    expect([...reviewRoleCodes([role("helpers", true), role("alumni", false)])].sort()).toEqual(["helpers", "moderator"]);
    expect([...reviewRoleCodes()]).toEqual(["moderator"]);
  });
});
