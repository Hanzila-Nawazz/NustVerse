# `frontend/src/lib/api/identity.ts`

**Purpose**: Typed API client functions for the identity-catalogue Go service. Used by Server Components (via fetch with auth header) and React Query hooks (via browser fetch through Kong `/api/`).

## Functions

```ts
// Profile
export async function getMyProfile(jwt: string): Promise<Profile>
export async function createProfile(jwt: string, req: CreateProfileRequest): Promise<Profile>
export async function updateProfile(jwt: string, req: UpdateProfileRequest): Promise<Profile>
export async function changeBatch(jwt: string, newYear: number): Promise<void>

// Catalogue
export async function getCampuses(jwt: string): Promise<Campus[]>
export async function getSchools(jwt: string, campusId: string): Promise<School[]>
export async function getProgrammes(jwt: string, schoolId: string): Promise<Programme[]>
export async function getCourses(jwt: string, programmeId: string): Promise<Course[]>
export async function getOfferings(jwt: string, courseId: string): Promise<CourseOffering[]>
export async function getOffering(jwt: string, offeringId: string): Promise<CourseOffering>
export async function getTerms(jwt: string): Promise<Term[]>
export async function getInstructors(jwt: string, schoolId: string): Promise<Instructor[]>
export async function getResourceTypes(jwt: string): Promise<ResourceType[]>
```

## Notes
- Each function prepends `/api/` and attaches `Authorization: Bearer {jwt}` header.
- Returns typed objects matching Go response envelopes; throws `ApiError` on non-2xx responses.
