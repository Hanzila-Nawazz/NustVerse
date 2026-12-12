import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, request } from "../src/lib/api";
import { allStaffPages, hasStaffAccess, staffApi, staffError, staffQuery, type Role } from "../src/lib/staffApi";

vi.mock("../src/lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/lib/api")>(),
  request: vi.fn(),
}));

beforeEach(() => vi.clearAllMocks());

describe("staff access", () => {
  it.each<[Role[], boolean, boolean]>([
    [["student"], false, false],
    [["student", "moderator"], true, false],
    [["student", "administrator"], true, true],
    [["student", "moderator", "administrator"], true, true],
  ])("gates navigation and pages for %j", (roles, review, admin) => {
    const profile = { roles, is_suspended: false };
    expect(hasStaffAccess(profile, "review")).toBe(review);
    expect(hasStaffAccess(profile, "admin")).toBe(admin);
  });

  it("denies both areas while signed out or suspended", () => {
    for (const area of ["review", "admin"] as const) {
      expect(hasStaffAccess(undefined, area)).toBe(false);
      expect(hasStaffAccess({ roles: ["administrator"], is_suspended: true }, area)).toBe(false);
    }
  });
});

describe("staff API", () => {
  it("omits empty filters and preserves false and encoded search terms", () => {
    expect(staffQuery("/admin/users", { q: "A & B", page: 2, is_suspended: false, role: "", programme_id: undefined }))
      .toBe("/admin/users?q=A+%26+B&page=2&is_suspended=false");
    expect(staffQuery("/admin/settings", {})).toBe("/admin/settings");
  });

  it("loads all pages in server order", async () => {
    const load = vi.fn(async (page: number) => ({
      items: [page * 10], pagination: { page, per_page: 1, has_more: page < 3 },
    }));
    expect(await allStaffPages(load)).toEqual([10, 20, 30]);
    expect(load.mock.calls).toEqual([[1], [2], [3]]);
  });

  it("uses the authenticated request helper for profile, preview and decisions", async () => {
    const signal = new AbortController().signal;
    await staffApi.profile(signal);
    await staffApi.preview("resource", "file");
    await staffApi.review("resource", { decision: "changes_requested", reason: "Add a source" });
    expect(request).toHaveBeenNthCalledWith(1, "/me/profile", { signal });
    expect(request).toHaveBeenNthCalledWith(2, "/moderation/resources/resource/files/file/preview-url", { method: "POST", body: undefined });
    expect(request).toHaveBeenNthCalledWith(3, "/moderation/resources/resource/review", {
      method: "POST", body: { decision: "changes_requested", reason: "Add a source" },
    });
  });

  it("lists reported resources with page and optional programme scope", async () => {
    const signal = new AbortController().signal;
    await staffApi.reports({ page: 2 }, signal);
    await staffApi.reports({ page: 1, programme_id: "programme" }, signal);
    expect(request).toHaveBeenNthCalledWith(1, "/moderation/reports?page=2", { signal });
    expect(request).toHaveBeenNthCalledWith(2, "/moderation/reports?page=1&programme_id=programme", { signal });
  });

  it("dismisses reports with the moderator's reason", async () => {
    await staffApi.dismissReports("resource", "Checked, right course");
    expect(request).toHaveBeenCalledWith("/moderation/reports/resource/dismiss", {
      method: "POST", body: { reason: "Checked, right course" },
    });
  });

  it("uses explicit mutation methods and includes the audit reason", async () => {
    await staffApi.revokeRole("user", "moderator", "Role rotation");
    await staffApi.saveSetting("uploads.daily_limit", 10, 5, "Capacity");
    expect(request).toHaveBeenNthCalledWith(1, "/admin/users/user/roles/moderator", {
      method: "DELETE", body: { reason: "Role rotation" },
    });
    expect(request).toHaveBeenNthCalledWith(2, "/admin/settings/uploads.daily_limit", {
      method: "PATCH", body: { value: 10, expected: { value: 5 }, reason: "Capacity" },
    });
  });

  it("explains the server's self-approval denial in context", () => {
    const forbidden = new ApiError(403, "forbidden");
    expect(staffError(forbidden, true)).toContain("A different reviewer");
    expect(staffError(forbidden)).toBe(forbidden.message);
  });
});
