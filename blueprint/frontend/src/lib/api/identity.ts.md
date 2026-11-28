# Blueprint: `frontend/src/lib/api/identity.ts`

## Purpose

Type-safe API client functions for all calls to the **identity-catalogue** service
(`/identity/*` routes behind Kong). Used by React components, page components, and
custom hooks (`useAuth`, profile hooks) throughout the Next.js frontend.

Responsibilities:
- **Profile creation**: `POST /identity/profiles` after Supabase email verification
  (AUTH4). Sends programme_id, admission_year, display_name.
- **Own profile read**: `GET /identity/profiles/me` — returns the full profile including
  sensitive fields (section, residence, visibility flags).
- **Public profile read**: `GET /identity/profiles/:id` — returns `profile_directory`
  view row (privacy-filtered, computed `year_tag`).
- **Profile update**: `PATCH /identity/profiles/me` — display_name, section, residence,
  show_section, show_residence.
- **Batch self-correction**: `PATCH /identity/profiles/me/batch` — `{ newYear: number }`.
- **Support request submission**: `POST /identity/profiles/me/support-requests`.
- **Catalogue browsing** (read-only, authenticated students):
  - `GET /identity/catalogue/campuses`
  - `GET /identity/catalogue/schools?campusId=`
  - `GET /identity/catalogue/programmes?schoolId=`
  - `GET /identity/catalogue/courses?schoolId=&q=` (normalized-code search + alias)
  - `GET /identity/catalogue/instructors?schoolId=&q=`
  - `GET /identity/catalogue/terms`
  - `GET /identity/catalogue/resource-types`
- **Domain validation**: `GET /identity/domains/check?email=` — returns whether a given
  email's domain is in `allowed_email_domains` (used during registration flow).

All requests include the Supabase session JWT in `Authorization: Bearer <token>` via the
shared `apiFetch` helper from `frontend/src/lib/api/client.ts`.

---

## Package / module

```typescript
// frontend/src/lib/api/identity.ts
// No default export — all named exports.
```

---

## Imports

```typescript
import { apiFetch } from "@/lib/api/client";           // shared fetch wrapper with auth header
import type {
  Profile,
  ProfileDirectoryEntry,
  CreateProfileInput,
  UpdateProfileInput,
  BatchChangeInput,
  SupportRequestInput,
  SupportRequestResponse,
  Campus,
  School,
  Programme,
  Course,
  Instructor,
  Term,
  ResourceType,
  DomainCheckResponse,
  PaginatedResponse,
} from "@/lib/types/api";                              // frontend/src/lib/types/api.ts
```

---

## Exports

### Profile functions

```typescript
/**
 * Create the user's profile after email verification (AUTH4, PROF1–3).
 * Called once from the /onboarding page.
 * POST /identity/profiles
 * @throws ApiError with status 409 if profile already exists
 * @throws ApiError with status 422 if validation fails
 */
export async function createProfile(
  input: CreateProfileInput
): Promise<Profile>

/**
 * Fetch the authenticated user's own full profile.
 * GET /identity/profiles/me
 * @throws ApiError with status 401 if unauthenticated
 * @throws ApiError with status 404 if profile not yet created
 */
export async function getMyProfile(): Promise<Profile>

/**
 * Fetch a public profile directory entry for any user.
 * GET /identity/profiles/:id
 * @throws ApiError with status 404 if the user has no profile
 */
export async function getPublicProfile(userId: string): Promise<ProfileDirectoryEntry>

/**
 * Update the authenticated user's profile metadata (PROF4–5).
 * PATCH /identity/profiles/me
 * Fields omitted from input are left unchanged.
 * @throws ApiError with status 422 on validation failure
 */
export async function updateProfile(
  input: UpdateProfileInput
): Promise<Profile>

/**
 * Submit a one-time admission year self-correction (PROF5).
 * PATCH /identity/profiles/me/batch
 * @throws ApiError with status 403 if the self-change quota is exhausted
 */
export async function changeBatch(input: BatchChangeInput): Promise<void>

/**
 * Submit a support request (batch correction after quota, account issue, etc.).
 * POST /identity/profiles/me/support-requests
 * @throws ApiError with status 409 if a pending batch_correction already exists
 */
export async function submitSupportRequest(
  input: SupportRequestInput
): Promise<SupportRequestResponse>
```

### Catalogue browsing functions

```typescript
/**
 * List all active campuses.
 * GET /identity/catalogue/campuses
 * Returns campuses ordered by name.
 */
export async function getCampuses(): Promise<Campus[]>

/**
 * List schools for a given campus.
 * GET /identity/catalogue/schools?campusId=<uuid>
 */
export async function getSchools(campusId: string): Promise<School[]>

/**
 * List active programmes for a given school.
 * GET /identity/catalogue/programmes?schoolId=<uuid>
 */
export async function getProgrammes(schoolId: string): Promise<Programme[]>

/**
 * Search or list courses by school, optionally filtered by query string.
 * Kong normalises the query to match normalized_code / aliases (SRCH1–2).
 * GET /identity/catalogue/courses?schoolId=<uuid>&q=<string>
 */
export async function getCourses(
  schoolId: string,
  query?: string
): Promise<Course[]>

/**
 * Search or list instructors linked to a school.
 * GET /identity/catalogue/instructors?schoolId=<uuid>&q=<string>
 */
export async function getInstructors(
  schoolId: string,
  query?: string
): Promise<Instructor[]>

/**
 * List all available terms (season + year).
 * GET /identity/catalogue/terms
 */
export async function getTerms(): Promise<Term[]>

/**
 * List active resource types (admin-managed, dynamically configurable).
 * GET /identity/catalogue/resource-types
 */
export async function getResourceTypes(): Promise<ResourceType[]>

/**
 * Check whether the given email's domain is in allowed_email_domains (AUTH1).
 * Used during registration to surface an early validation message.
 * GET /identity/domains/check?email=<encoded-email>
 */
export async function checkEmailDomain(
  email: string
): Promise<DomainCheckResponse>
```

---

## Key type shapes (defined in `frontend/src/lib/types/api.ts`)

```typescript
// Profile — own full profile
interface Profile {
  id: string;                       // Supabase Auth user UUID
  display_name: string;             // 1–120 chars (PROF1)
  programme_id: string | null;
  admission_year: number | null;
  section: string | null;           // 1–30 chars (PROF4)
  residence: "hostellite" | "day_scholar" | null;  // (PROF4)
  show_section: boolean;
  show_residence: boolean;
  batch_self_changes: number;       // 0 or 1 (PROF5)
  suspended_at: string | null;
  created_at: string;
  updated_at: string;
}

// ProfileDirectoryEntry — public view (privacy-filtered)
interface ProfileDirectoryEntry {
  id: string;
  display_name: string;
  programme_id: string | null;
  school_id: string | null;
  campus_id: string | null;
  admission_year: number | null;
  section: string | null;           // null when show_section = false
  residence: string | null;         // null when show_residence = false
  year_tag: string | null;          // e.g. "Junior", "Senior (OG)", "Alumni"
}

// CreateProfileInput
interface CreateProfileInput {
  display_name: string;
  programme_id: string;
  admission_year: number;
  section?: string;
  residence?: "hostellite" | "day_scholar";
  show_section?: boolean;
  show_residence?: boolean;
}

// UpdateProfileInput (all optional — PATCH semantics)
interface UpdateProfileInput {
  display_name?: string;
  section?: string;
  residence?: "hostellite" | "day_scholar" | null;
  show_section?: boolean;
  show_residence?: boolean;
}

// BatchChangeInput
interface BatchChangeInput {
  new_year: number;
}

// SupportRequestInput
interface SupportRequestInput {
  category: "batch_correction" | "account_issue" | "feedback" | "other";
  reason: string;
  requested_year?: number;          // required when category = "batch_correction"
}

// DomainCheckResponse
interface DomainCheckResponse {
  allowed: boolean;
  domain: string;
}

// Campus
interface Campus {
  id: string;
  code: string;
  name: string;
  city: string;
  location: string | null;
  is_active: boolean;
}
// (School, Programme, Course, Instructor, Term, ResourceType follow the DB column shape)
```

---

## Connections to other files

| File | Relationship |
|---|---|
| `frontend/src/lib/api/client.ts` | Provides `apiFetch(url, options)` with `Authorization: Bearer` header injected from Supabase session |
| `frontend/src/lib/types/api.ts` | Defines all request/response interfaces used here |
| `frontend/src/hooks/useAuth.ts` | Calls `createProfile`, `getMyProfile`; reads `profile_complete` from Supabase `user_metadata` |
| `frontend/src/app/(auth)/register/page.tsx` | Calls `checkEmailDomain` for early validation |
| `frontend/src/app/onboarding/page.tsx` | Calls `createProfile`, `getProgrammes`, `getSchools` |
| `frontend/src/app/(app)/profile/page.tsx` | Calls `getMyProfile`, `updateProfile`, `changeBatch`, `submitSupportRequest` |
| `frontend/src/app/users/[id]/page.tsx` | Calls `getPublicProfile` |
| `frontend/src/components/resource/UploadForm.tsx` | Calls `getCourses`, `getInstructors`, `getTerms`, `getResourceTypes` for dropdowns |
| `frontend/src/lib/supabase/client.ts` | Supabase browser client used by `apiFetch` to get the current session token |
| `services/identity-catalogue/internal/handler/profile.go` | Backend handler that processes these requests |
| `services/identity-catalogue/internal/handler/catalogue.go` | Backend handler for `/identity/catalogue/*` and `/identity/domains/*` routes |

---

## Error handling

```typescript
// apiFetch throws an ApiError on non-2xx responses:
class ApiError extends Error {
  constructor(
    public status: number,
    public message: string,
    public body?: unknown
  ) { super(message); }
}
```

| HTTP status | Caller action |
|---|---|
| `401` | `apiFetch` redirects to `/login` (or hook refreshes the session) |
| `403` | Caller surfaces "Permission denied" message |
| `404` | Caller renders "Not found" or empty state |
| `409` | Caller shows "Already exists / duplicate request" |
| `422` | Caller surfaces field-level validation errors from body |
| `429` | Caller shows "Too many requests; try again later" |
| `5xx` | Caller shows generic error toast |

---

## Config / env vars

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_API_URL` | Base URL for Kong gateway, e.g. `https://api.nustverse.edu.pk`; used by `apiFetch` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (used by the Supabase client for auth tokens) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/public key (used by Supabase client) |

These are read by `frontend/src/lib/api/client.ts` and `frontend/src/lib/supabase/client.ts`.
This file contains no direct `process.env` calls.

---

## Test notes

- **Unit — `createProfile` success**: mock `apiFetch` returning `{ status: 201, body: Profile }`;
  assert returned object matches.
- **Unit — `createProfile` 409**: mock returning status 409; assert `ApiError` with status 409.
- **Unit — `checkEmailDomain` allowed**: mock returning `{ allowed: true }`; assert boolean.
- **Unit — `getCourses` with query**: assert URL includes `?schoolId=x&q=encoded` params.
- **Integration**: run against local dev stack (Kong → identity-catalogue → Supabase);
  `createProfile` with valid programme_id → 201; `getMyProfile` → matches created row.
- **Type safety**: TypeScript strict mode; no `any` casts; all error branches typed.
