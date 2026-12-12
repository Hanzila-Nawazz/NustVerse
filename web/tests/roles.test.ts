import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, request } from "../src/lib/api";
import { countPermissions, grantedPermissions, permissionGrid, setAllPermissions } from "../src/lib/roles";
import { staffApi, staffError } from "../src/lib/staffApi";

vi.mock("../src/lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/lib/api")>(),
  request: vi.fn(),
}));

beforeEach(() => vi.clearAllMocks());

describe("role permission grid", () => {
  it("fills every module in order and keeps saved rows", () => {
    const grid = permissionGrid([{ module: "review", can_view: true, can_edit: true, can_remove: false }]);
    expect(grid.map((row) => row.module)).toEqual(["browse", "upload", "review", "catalogue", "users", "settings"]);
    expect(countPermissions(grid)).toBe(2);
    expect(grantedPermissions(grid)).toEqual([{ module: "review", can_view: true, can_edit: true, can_remove: false }]);
  });

  it("enables and clears the whole grid", () => {
    expect(countPermissions(setAllPermissions(true))).toBe(18);
    expect(grantedPermissions(setAllPermissions(false))).toEqual([]);
  });
});

describe("role API", () => {
  it("creates, updates, deletes and lists role users with the audit reason", async () => {
    const body = { name: "Catalogue editor", permissions: [], reason: "New team" };
    await staffApi.saveRole(body);
    await staffApi.saveRole(body, "catalogue-editor");
    await staffApi.deleteRole("catalogue-editor", "Unused");
    await staffApi.roleUsers("catalogue-editor", 2);
    await staffApi.grantRole("user", "catalogue-editor", "Joins team");
    expect(request).toHaveBeenNthCalledWith(1, "/admin/roles", { method: "POST", body });
    expect(request).toHaveBeenNthCalledWith(2, "/admin/roles/catalogue-editor", { method: "PATCH", body });
    expect(request).toHaveBeenNthCalledWith(3, "/admin/roles/catalogue-editor", { method: "DELETE", body: { reason: "Unused" } });
    expect(request).toHaveBeenNthCalledWith(4, "/admin/roles/catalogue-editor/users?page=2", { signal: undefined });
    expect(request).toHaveBeenNthCalledWith(5, "/admin/users/user/roles", {
      method: "POST", body: { role_code: "catalogue-editor", reason: "Joins team" },
    });
  });

  it("turns a missing roles endpoint into a clear message", async () => {
    vi.mocked(request).mockRejectedValueOnce(new ApiError(404, "not_found"));
    const error = await staffApi.roles().catch((caught: unknown) => caught);
    expect(staffError(error)).toContain("not available on this server");
    expect(staffError(new ApiError(409, "role_locked"))).toContain("Built-in roles");
    expect(staffError(new ApiError(409, "role_in_use"))).toContain("every user");
  });
});
