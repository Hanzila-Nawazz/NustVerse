import type {
  AvatarContentType, AvatarUploadTarget, DashboardStats, CatalogueRequest, CatalogueRequestInput, CourseDetail, CourseFollow,
  NotificationPreferences, PublicProfile, RelatedResource, SearchSuggestion, SignedDownload, SupportRequest,
} from "./api-types";
import type {
  Bookmark, Catalogue, Contribution, DraftInput, MetadataInput, Notification,
  Option, Page, Profile, ProfileInput, Quota, ReportCategory, ResourceDetail, ResourceFile,
  RevisionInput, SearchResult, Session, Upload, UploadTarget, Verification,
} from "./api-types";

const accessKey = "nustverse.access";
const refreshKey = "nustverse.refresh";
const sessionEvent = "nustverse:session";
/** Sent when the server ended the session, for example after a sign-in in another browser. */
export const sessionEndedEvent = "nustverse:session-ended";
const endedKey = "nustverse.ended";
export const profileRequiredEvent = "nustverse:profile-required";

type StoredToken = { token: string; user: string };
let access: StoredToken | null = null;
let sessionVersion = 0;
let refreshPending: { token: string; version: number; result: Promise<StoredToken | null> } | undefined;

function readToken(storage: Storage, key: string): StoredToken | null {
  try {
    return JSON.parse(storage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function refreshToken() {
  return typeof window === "undefined" ? null : readToken(localStorage, refreshKey);
}

function accessToken() {
  if (typeof window === "undefined") return null;
  access ??= readToken(sessionStorage, accessKey);
  return access?.user === refreshToken()?.user ? access : null;
}

export function sessionUser() {
  return refreshToken()?.user ?? null;
}

export function subscribeSession(listener: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key !== refreshKey && event.key !== null) return;
    const stored = access ?? readToken(sessionStorage, accessKey);
    if (stored && stored.user !== sessionUser()) {
      access = null;
      sessionStorage.removeItem(accessKey);
    }
    listener();
  }
  window.addEventListener(sessionEvent, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(sessionEvent, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function setSession(session: Session) {
  sessionVersion += 1;
  storeSession(session);
}

function storeSession(session: Session) {
  const user = session.user.id;
  access = { token: session.access_token, user };
  sessionStorage.setItem(accessKey, JSON.stringify(access));
  localStorage.setItem(refreshKey, JSON.stringify({ token: session.refresh_token, user }));
  window.dispatchEvent(new Event(sessionEvent));
}

function clearSession() {
  sessionVersion += 1;
  access = null;
  sessionStorage.removeItem(accessKey);
  localStorage.removeItem(refreshKey);
  window.dispatchEvent(new Event(sessionEvent));
}

function endSession() {
  clearSession();
  sessionStorage.setItem(endedKey, "1");
  window.dispatchEvent(new Event(sessionEndedEvent));
}

/** True once after the server ended the session, so the sign-in page can say why it opened. */
export function takeSessionEnded() {
  const ended = sessionStorage.getItem(endedKey) !== null;
  sessionStorage.removeItem(endedKey);
  return ended;
}

const messages: Record<string, string> = {
  unauthorized: "Sign in again to continue.",
  email_not_verified: "Verify your NUST email before continuing.",
  azure_tenant_not_allowed: "Sign in with your NUST Microsoft account.",
  azure_identity_required: "Start again using Sign in with Microsoft.",
  oauth_code_invalid: "This Microsoft sign-in link expired or was already used. Please try again.",
  oauth_redirect_not_allowed: "Microsoft sign-in is unavailable from this address.",
  email_domain_not_allowed: "Use an email address from one of the allowed domains.",
  profile_incomplete: "Complete your academic profile to continue.",
  school_locked: "You can only upload for your own school.",
  inactive_programme: "Choose an active programme from the catalogue.",
  batch_change_requires_dedicated_endpoint: "This profile already has an admission year.",
  main_address_required: "You signed in with your other NUST address. Sign in with the address shown here to change it.",
  school_locked_to_email_domain: "Choose a programme in the school linked to your verified email.",
  account_suspended: "Your account is suspended.",
  forbidden: "You do not have access to this action.",
  not_found: "This item is no longer available.",
  validation_error: "Check the information you entered and try again.",
  password_weak: "That password is too weak. Use a capital letter, a small letter, a number and a symbol such as ! or @.",
  password_leaked: "That password is in a list of leaked passwords, so anyone could guess it. Choose a different one.",
  password_unchanged: "That is already your password. Choose a different one, or go back and sign in with it.",
  invalid_catalogue_choice: "Choose an available option from the catalogue.",
  unresolved_catalogue_choice: "Some catalogue choices still require approval.",
  rate_limited: "Too many requests. Wait a moment and try again.",
  upload_quota_exceeded: "You have reached today's upload limit.",
  upload_not_finalized: "The uploaded file is still waiting to be finalized.",
  invalid_upload: "The uploaded file could not be verified. Check the file and try again.",
  avatar_type: "Choose a JPEG, PNG or WebP image.",
  avatar_too_large: "Choose an image of 2 MB or less.",
  duplicate_report: "You have already reported this resource.",
  own_resource: "You cannot report your own file.",
  stale_edit: "Someone else changed this while you had it open, so nothing was saved. Close it and open it again to see the latest version.",
  conflict: "This action conflicts with an existing record or has already been completed.",
  invalid_state: "This action is unavailable in the resource's current state.",
  idempotency_conflict: "This submission has already been used for another revision.",
  dependency_unavailable: "The service is temporarily unavailable. Try again shortly.",
  timeout: "The request took too long. Try again.",
  offline: "Could not connect. Check your connection and try again.",
  configuration: "The archive API address has not been configured.",
  unexpected_response: "The service returned an unexpected response. Try again shortly.",
};

export class ApiError extends Error {
  constructor(public status: number, public code: string, public requestId?: string) {
    super(messages[code] ?? (status >= 500
      ? messages.dependency_unavailable
      : "The request could not be completed. Check the information and try again."));
  }
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}

type Options = {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  public?: boolean;
};

const gatewayCodes: Record<number, string> = {
  401: "unauthorized", 403: "forbidden", 404: "not_found", 429: "rate_limited",
};

async function fetchResponse(url: string, options: RequestInit, timeoutMs: number) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const response = await fetch(url, { ...options, signal, credentials: "omit", redirect: "error" });
    const data = response.headers.get("content-type")?.includes("json")
      ? await response.json().catch(() => null) : undefined;
    signal.throwIfAborted();
    return { response, data };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(0, timeout.aborted ? "timeout" : "offline");
  }
}

async function send<T>(path: string, { method = "GET", body, signal }: Options, token?: string): Promise<T> {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "");
  if (!base) throw new ApiError(0, "configuration");
  const headers = new Headers({ Accept: "application/json" });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const { response, data } = await fetchResponse(base + path, {
    method, signal, headers, cache: "no-store",
    body: body === undefined ? undefined : JSON.stringify(body),
  }, 15_000);
  if (!response.ok) {
    const code = data?.error?.code;
    throw new ApiError(response.status,
      typeof code === "string" ? code : gatewayCodes[response.status] ?? "http_error",
      data?.error?.request_id ?? response.headers.get("X-Request-ID") ?? undefined);
  }
  if (response.status !== 204 && data == null) throw new ApiError(response.status, "unexpected_response");
  return data as T;
}

async function renew(expected: StoredToken | null, version: number) {
  const refresh = refreshToken();
  if (!refresh || (expected && expected.user !== refresh.user)) return null;
  const current = accessToken();
  if (current && current.token !== expected?.token) return current;
  const token = refresh.token;
  if (refreshPending?.token === token && refreshPending.version === version) return refreshPending.result;

  function isCurrent() {
    return sessionVersion === version && refreshToken()?.token === token;
  }

  const result = (async () => {
    try {
      const session = await send<Session>("/auth/refresh", { method: "POST", body: { refresh_token: token } });
      if (!isCurrent()) return null;
      storeSession(session);
      return accessToken();
    } catch (error) {
      if (!isCurrent()) return null;
      // A lost connection, a busy server or a rate limit says nothing about the session, so keep it.
      if (!(error instanceof ApiError) || error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500) throw error;
      endSession();
      return null;
    }
  })().finally(() => {
    if (refreshPending?.result === result) refreshPending = undefined;
  });
  refreshPending = { token, version, result };
  return result;
}

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  options.signal?.throwIfAborted();
  if (options.public) return send<T>(path, options);
  const user = sessionUser();
  const version = sessionVersion;
  const isCurrent = () => version === sessionVersion && user === sessionUser();
  const initial = accessToken() ?? await renew(null, version);
  if (!initial || initial.user !== user || !isCurrent()) throw new ApiError(401, "unauthorized");

  async function sendForSession(token: string) {
    const result = await send<T>(path, options, token);
    if (!isCurrent()) throw new ApiError(401, "unauthorized");
    return result;
  }

  try {
    try {
      return await sendForSession(initial.token);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      options.signal?.throwIfAborted();
      if (!isCurrent()) throw error;
      const replacement = await renew(initial, version);
      if (!replacement || replacement.user !== user || !isCurrent()) throw error;
      options.signal?.throwIfAborted();
      try {
        return await sendForSession(replacement.token);
      } catch (retryError) {
        if (retryError instanceof ApiError && retryError.status === 401 &&
            isCurrent() && accessToken()?.token === replacement.token) endSession();
        throw retryError;
      }
    }
  } catch (error) {
    if (error instanceof ApiError && error.code === "profile_incomplete" && isCurrent()) {
      window.dispatchEvent(new Event(profileRequiredEvent));
    }
    throw error;
  }
}

function post<T>(path: string, body?: unknown, options?: Pick<Options, "public" | "signal">) {
  return request<T>(path, { method: "POST", body, ...options });
}

export function query(path: string, values: Record<string, string | number | boolean>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) params.set(key, String(value));
  return `${path}?${params}`;
}

export async function listCatalogue<K extends keyof Catalogue>(
  name: K, filters: Record<string, string> = {}, signal?: AbortSignal,
) {
  const items: Catalogue[K][] = [];
  for (let page = 1; page <= 500; page += 1) {
    const result = await request<Page<Catalogue[K]>>(
      query(`/catalogue/${name}`, { ...filters, page, per_page: 100 }), { signal },
    );
    items.push(...result.items);
    if (!result.pagination.has_more) break;
  }
  return items;
}

export const avatarContentTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export const avatarMaxBytes = 2_097_152;

// Signed storage PUT. Never sends the API bearer token to storage.
async function putSigned(upload: UploadTarget["upload"], file: File, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const headers = new Headers(upload.headers);
  const length = headers.get("Content-Length");
  if (length !== null && length !== String(file.size)) throw new ApiError(0, "invalid_upload");
  // Browsers forbid setting Content-Length. The File body supplies the signed value.
  headers.delete("Content-Length");
  const { response } = await fetchResponse(upload.url, { method: upload.method, headers, body: file, signal }, 120_000);
  if (!response.ok) throw new ApiError(response.status, "invalid_upload");
}

export const api = {
  allowedDomains: (signal?: AbortSignal) => request<{ domains: string[] }>("/auth/allowed-domains", { public: true, signal }),
  // email in these replies is the address the link was sent to.
  register: (email: string) => post<{ verification_required: true; email: string }>("/auth/register", { email }, { public: true }),
  login: (email: string, password: string) => post<Session>("/auth/login", { email, password }, { public: true }),
  startAzureOAuth: (redirectOrigin: string, codeChallenge: string) =>
    post<{ authorize_url: string }>("/auth/oauth/azure/start", { redirect_origin: redirectOrigin, code_challenge: codeChallenge }, { public: true }),
  finishAzureOAuth: (code: string, codeVerifier: string) =>
    post<Session>("/auth/oauth/callback", { code, code_verifier: codeVerifier }, { public: true }),
  verify: (body: Verification) => post<(Session & { password_refused?: string }) | { email_change_pending: boolean }>("/auth/verify", body, { public: true }),
  /** Sets a password with the session an emailed link opened, before that session is stored in this browser. */
  choosePassword: (session: Session, password: string) =>
    send<void>("/auth/password", { method: "PATCH", body: { password } }, session.access_token),
  resend: (email: string) => post<{ verification_required: true; email: string }>("/auth/resend", { email }, { public: true }),
  reset: (email: string) => post<{ accepted: true; email: string }>("/auth/password-reset", { email }, { public: true }),
  async logout() {
    const user = sessionUser();
    const version = sessionVersion;
    try {
      await post<void>("/auth/logout");
    } catch (error) {
      if (version === sessionVersion && sessionUser() === user) throw error;
    } finally {
      if (version === sessionVersion && sessionUser() === user) clearSession();
    }
  },
  profile: (signal?: AbortSignal) => request<Profile>("/me/profile", { signal }),
  saveProfile: (body: ProfileInput) => request<Profile>("/me/profile", { method: "PUT", body }),
  uploads: (page: number, signal?: AbortSignal) => request<Page<Upload>>(query("/me/resources", { page }), { signal }),
  bookmarks: (page: number, signal?: AbortSignal) => request<Page<Bookmark>>(query("/me/bookmarks", { page }), { signal }),
  notifications: (page: number, signal?: AbortSignal) => request<Page<Notification>>(query("/me/notifications", { page }), { signal }),
  readNotification: (id: string) => post<{ id: string; read_at: string }>(`/me/notifications/${id}/read`),
  search: (params: Record<string, string | number>, signal?: AbortSignal) =>
    request<Page<SearchResult>>(query("/search", params), { signal }),
  detail: (id: string, signal?: AbortSignal) => request<ResourceDetail>(`/resources/${id}`, { signal }),
  bookmark: (id: string, enabled: boolean) =>
    request<{ bookmarked: boolean }>(`/resources/${id}/bookmark`, { method: enabled ? "PUT" : "DELETE" }),
  helpful: (id: string, enabled: boolean) =>
    request<{ helpful_count: number; has_voted_helpful: boolean }>(`/resources/${id}/helpful`, { method: enabled ? "PUT" : "DELETE" }),
  report: (id: string, category: ReportCategory, details: string) =>
    post<{ reported: boolean; auto_hidden: boolean }>(`/resources/${id}/reports`, { category, details: details || undefined }),
  download: (id: string, file: string, disposition: SignedDownload["disposition"] = "attachment", signal?: AbortSignal) =>
    post<SignedDownload>(`/resources/${id}/files/${file}/download-url`, { disposition }, { signal }),
  quota: (signal?: AbortSignal) => request<Quota>("/me/upload-quota", { signal }),
  /** Creates or returns a tag by normalised name (POST /tags, 20 per hour per student). */
  createTag: (name: string) => post<Option & { is_active: boolean }>("/tags", { name }),
  /** weeksAgo 0 (current week) to 8. The query is only sent for older weeks. */
  dashboardStats: (signal?: AbortSignal, weeksAgo = 0) =>
    request<DashboardStats>(weeksAgo > 0 ? `/me/dashboard-stats?weeks_ago=${weeksAgo}` : "/me/dashboard-stats", { signal }),
  createDraft: (body: DraftInput, signal: AbortSignal) => post<Contribution>("/resources/drafts", body, { signal }),
  createRevision: (id: string, body: RevisionInput, signal: AbortSignal) =>
    post<{ id: string }>(`/resources/${id}/revisions`, body, { signal }),
  uploadUrl: (revision: string, body: { slot: number; original_name: string; byte_size: number; content_type?: string }, signal: AbortSignal) =>
    post<UploadTarget>(`${revision}/upload-urls`, body, { signal }),
  uploadFile: (target: UploadTarget, file: File, signal?: AbortSignal) => putSigned(target.upload, file, signal),
  removeFile: (revision: string, file: string, signal: AbortSignal) =>
    request<void>(`${revision}/files/${file}`, { method: "DELETE", signal }),
  completeFile: (revision: string, target: Pick<UploadTarget, "file_id" | "session_id">, signal: AbortSignal) =>
    post<ResourceFile>(`${revision}/files/${target.file_id}/complete`, { session_id: target.session_id }, { signal }),
  patchMetadata: (id: string, body: MetadataInput, signal: AbortSignal) =>
    request<Contribution>(`/resources/${id}/metadata`, { method: "PATCH", body, signal }),
  submit: (id: string, revision_id: string, idempotency_key: string, signal: AbortSignal) =>
    post<{ submission_id: string; resource: Contribution }>(`/resources/${id}/submit`, { revision_id, idempotency_key }, { signal }),
  course: (id: string, signal?: AbortSignal) => request<CourseDetail>(`/catalogue/courses/${id}`, { signal }),
  followCourse: (id: string, following: boolean) =>
    request<{ following: boolean }>(`/courses/${id}/follow`, { method: following ? "PUT" : "DELETE" }),
  courseFollows: (page: number, signal?: AbortSignal) =>
    request<Page<CourseFollow>>(query("/me/course-follows", { page }), { signal }),
  suggestions: (q: string, signal?: AbortSignal) =>
    request<{ items: SearchSuggestion[] }>(query("/search/suggestions", { q }), { signal }),
  related: (id: string, signal?: AbortSignal) =>
    request<Page<RelatedResource>>(query(`/resources/${id}/related`, { per_page: 5 }), { signal }),
  createCatalogueRequest: (body: CatalogueRequestInput) => post<CatalogueRequest>("/catalogue/requests", body),
  catalogueRequests: (page: number, signal?: AbortSignal) =>
    request<Page<CatalogueRequest>>(query("/me/catalogue-requests", { page }), { signal }),
  supportRequests: (page: number, signal?: AbortSignal) =>
    request<Page<SupportRequest>>(query("/me/support-requests", { page }), { signal }),
  publicProfile: (id: string, signal?: AbortSignal) => request<PublicProfile>(`/users/${id}`, { signal }),
  publicResources: (id: string, page: number, signal?: AbortSignal) =>
    request<Page<Upload>>(query(`/users/${id}/resources`, { page }), { signal }),
  updateDraft: (id: string, body: Partial<DraftInput>, signal?: AbortSignal) =>
    request<Contribution>(`/resources/${id}/draft`, { method: "PATCH", body, signal }),
  deleteDraft: (id: string) => request<void>(`/resources/${id}/draft`, { method: "DELETE" }),
  notificationPreferences: (signal?: AbortSignal) => request<NotificationPreferences>("/me/notification-preferences", { signal }),
  saveNotificationPreferences: (body: { email_enabled: boolean; email_to?: string }) =>
    request<NotificationPreferences>("/me/notification-preferences", { method: "PUT", body }),
  unreadCount: (signal?: AbortSignal) => request<{ unread_count: number }>("/me/notifications/unread-count", { signal }),
  readAllNotifications: () => post<{ marked_count: number }>("/me/notifications/read-all"),
  requestSchoolChange: (requested_school_id: string, reason: string) =>
    post<{ id: string }>("/me/support-requests", { category: "school_change", requested_school_id, reason }),
  manage: (id: string, signal?: AbortSignal) => request<Contribution>(`/resources/${id}/manage`, { signal }),
  avatarUploadURL: (contentType: AvatarContentType, byteSize: number, signal?: AbortSignal) =>
    post<AvatarUploadTarget>("/me/avatar/upload-url", { content_type: contentType, byte_size: byteSize }, { signal }),
  setAvatar: (uploadKey: string, signal?: AbortSignal) =>
    request<Profile>("/me/avatar", { method: "PUT", body: { upload_key: uploadKey }, signal }),
  removeAvatar: (signal?: AbortSignal) => request<Profile>("/me/avatar", { method: "DELETE", signal }),
  /** Requests a signed URL, PUTs the file straight to private storage, then sets it. Returns the updated profile. */
  async uploadAvatar(file: File, signal?: AbortSignal): Promise<Profile> {
    if (!(avatarContentTypes as readonly string[]).includes(file.type)) throw new ApiError(0, "avatar_type");
    if (file.size < 1 || file.size > avatarMaxBytes) throw new ApiError(0, "avatar_too_large");
    const target = await api.avatarUploadURL(file.type as AvatarContentType, file.size, signal);
    await putSigned(target.upload, file, signal);
    return api.setAvatar(target.upload_key, signal);
  },
};
