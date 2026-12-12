import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, request, sessionUser, setSession } from "../src/lib/api";

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

function tokens(suffix: string) {
  return {
    access_token: `access-${suffix}`, refresh_token: `refresh-${suffix}`,
    expires_in: 3600, token_type: "bearer" as const, user: { id: "student", email_verified: true },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const base = "https://archive.test/api/v1";
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("sessionStorage", storage());
  vi.stubGlobal("localStorage", storage());
  vi.stubGlobal("window", new EventTarget());
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", `${base}/`);
  setSession(tokens("old"));
});

describe("API client", () => {
  it("keeps tokens in the correct stores and omits them on public calls", async () => {
    expect(sessionStorage.getItem("nustverse.access")).toContain("access-old");
    expect(localStorage.getItem("nustverse.refresh")).toContain("refresh-old");
    expect(localStorage.getItem("nustverse.access")).toBeNull();
    expect(sessionStorage.getItem("nustverse.refresh")).toBeNull();
    fetchMock.mockResolvedValue(Response.json({ domains: ["example.test"] }));
    await expect(api.allowedDomains()).resolves.toEqual({ domains: ["example.test"] });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(`${base}/auth/allowed-domains`);
    expect(new Headers(options?.headers).has("Authorization")).toBe(false);
    expect(options?.credentials).toBe("omit");
  });

  it("refreshes once for concurrent 401s and retries with the new access token", async () => {
    fetchMock.mockImplementation(async (url, options) => {
      if (url === `${base}/auth/refresh`) {
        expect(JSON.parse(String(options?.body))).toEqual({ refresh_token: "refresh-old" });
        return Response.json(tokens("new"));
      }
      const token = new Headers(options?.headers).get("Authorization");
      return token === "Bearer access-new" ? Response.json({ ok: true }) : Response.json({}, { status: 401 });
    });
    await expect(Promise.all([request("/one"), request("/two")])).resolves.toEqual([{ ok: true }, { ok: true }]);
    expect(fetchMock.mock.calls.filter(([url]) => url === `${base}/auth/refresh`)).toHaveLength(1);
    expect(localStorage.getItem("nustverse.refresh")).toContain("refresh-new");
  });

  it("clears both tokens after the retried request is rejected", async () => {
    fetchMock.mockImplementation(async (url) => url === `${base}/auth/refresh`
      ? Response.json(tokens("new")) : Response.json({}, { status: 401 }));
    await expect(request("/me/profile")).rejects.toMatchObject({ code: "unauthorized" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sessionUser()).toBeNull();
    expect(sessionStorage.getItem("nustverse.access")).toBeNull();
  });

  it("refreshes a new sign-in independently of a pending refresh from the previous session", async () => {
    const oldRefreshStarted = deferred<void>();
    const oldRefresh = deferred<Response>();
    fetchMock.mockImplementation(async (url, options) => {
      if (url === `${base}/auth/refresh`) {
        const body = JSON.parse(String(options?.body));
        if (body.refresh_token === "refresh-old") {
          oldRefreshStarted.resolve();
          return oldRefresh.promise;
        }
        expect(body.refresh_token).toBe("refresh-login");
        return Response.json(tokens("new"));
      }
      const token = new Headers(options?.headers).get("Authorization");
      return token === "Bearer access-new" ? Response.json({ ok: true }) : Response.json({}, { status: 401 });
    });
    const oldRequest = request("/me/profile");
    const oldRequestFailed = expect(oldRequest).rejects.toMatchObject({ code: "unauthorized" });
    await oldRefreshStarted.promise;

    setSession(tokens("login"));
    await expect(request("/me/profile")).resolves.toEqual({ ok: true });
    oldRefresh.resolve(Response.json(tokens("stale")));
    await oldRequestFailed;
    expect(localStorage.getItem("nustverse.refresh")).toContain("refresh-new");
  });

  it("keeps a fresh sign-in when the previous session finishes signing out", async () => {
    const logoutStarted = deferred<void>();
    const logout = deferred<Response>();
    fetchMock.mockImplementationOnce(async () => {
      logoutStarted.resolve();
      return logout.promise;
    });
    const signingOut = api.logout();
    await logoutStarted.promise;

    setSession(tokens("login"));
    logout.resolve(new Response(null, { status: 204 }));
    await signingOut;
    expect(localStorage.getItem("nustverse.refresh")).toContain("refresh-login");
  });

  it("discards a protected response that belongs to a previous sign-in", async () => {
    const result = deferred<Response>();
    fetchMock.mockReturnValueOnce(result.promise);
    const oldRequest = request("/me/profile");
    const rejection = expect(oldRequest).rejects.toMatchObject({ code: "unauthorized" });
    setSession(tokens("login"));
    result.resolve(Response.json({ display_name: "Previous profile" }));
    await rejection;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("nustverse.refresh")).toContain("refresh-login");
  });

  it("skips an upload mutation if the contribution form has already closed", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(api.createRevision("draft", {
      content_kind: "files", confirm_sharing_rights: true,
    }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps JSON errors and gateway rate limits without treating login as token expiry", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({
      error: { code: "email_domain_not_allowed", request_id: "test-id" },
    }, { status: 422 })).mockResolvedValueOnce(Response.json({ message: "rate limit" }, { status: 429 }));
    await expect(api.register("student@example.test", "Synthetic22")).rejects.toMatchObject({
      code: "email_domain_not_allowed", requestId: "test-id",
    });
    await expect(api.login("student@example.test", "Synthetic22")).rejects.toMatchObject({ code: "rate_limited" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sessionUser()).toBe("student");
  });

  it("sends signed file headers and bytes directly without the API token", async () => {
    const file = new File(["data"], "notes.pdf", { type: "application/pdf" });
    const headers = { "Content-Type": file.type, "Content-Length": String(file.size) };
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }));
    await api.uploadFile({
      file_id: "file", session_id: "session", expires_at: "2026-12-12T12:00:00Z",
      upload: { url: "https://objects.test/signed", method: "PUT", headers },
    }, file);
    expect(fetchMock).toHaveBeenCalledWith("https://objects.test/signed", expect.objectContaining({
      method: "PUT", body: file, headers: new Headers({ "Content-Type": file.type }), credentials: "omit",
    }));
  });

  it("keeps a failed API call in plain English", () => {
    expect(new ApiError(403, "profile_incomplete").message).toBe("Complete your academic profile to continue.");
    expect(new ApiError(403, "own_resource").message).toBe("You cannot report your own file.");
  });
});
