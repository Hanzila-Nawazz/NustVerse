import { afterEach, beforeEach, vi } from "vitest";
vi.mock("server-only", () => ({}));
beforeEach(() => { vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network request in unit test"); })); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
