// Edge-safe inventory of implemented operations. No runtime server imports.
import type { Guard } from './auth';
export interface Endpoint { operationId: string; method: string; path: string; guard: Guard; status: number; srs: string }
export const endpoints = [
  {
    "operationId": "allowedDomains",
    "method": "GET",
    "path": "/api/v1/auth/allowed-domains",
    "guard": "Public",
    "status": 200,
    "srs": "AUTH1"
  },
  {
    "operationId": "register",
    "method": "POST",
    "path": "/api/v1/auth/register",
    "guard": "Public",
    "status": 202,
    "srs": "AUTH1-5"
  },
  {
    "operationId": "login",
    "method": "POST",
    "path": "/api/v1/auth/login",
    "guard": "Public",
    "status": 200,
    "srs": "AUTH2-4"
  },
  {
    "operationId": "refreshSession",
    "method": "POST",
    "path": "/api/v1/auth/refresh",
    "guard": "Public",
    "status": 200,
    "srs": "AUTH3-4"
  },
  {
    "operationId": "logout",
    "method": "POST",
    "path": "/api/v1/auth/logout",
    "guard": "Token",
    "status": 204,
    "srs": "AUTH3-4"
  },
  {
    "operationId": "verifyEmail",
    "method": "POST",
    "path": "/api/v1/auth/verify",
    "guard": "Public",
    "status": 200,
    "srs": "AUTH3-4"
  },
  {
    "operationId": "resendVerification",
    "method": "POST",
    "path": "/api/v1/auth/resend",
    "guard": "Public",
    "status": 202,
    "srs": "AUTH3-4"
  },
  {
    "operationId": "beforeUserCreated",
    "method": "POST",
    "path": "/api/v1/auth/hooks/before-user-created",
    "guard": "Hook",
    "status": 200,
    "srs": "AUTH1 SEC6-8"
  },
  {
    "operationId": "getMyProfile",
    "method": "GET",
    "path": "/api/v1/me/profile",
    "guard": "Token",
    "status": 200,
    "srs": "PROF1-6 AUTH5"
  },
  {
    "operationId": "upsertMyProfile",
    "method": "PUT",
    "path": "/api/v1/me/profile",
    "guard": "Verified",
    "status": 200,
    "srs": "PROF1-6 AUTH5"
  },
  {
    "operationId": "changeOwnBatch",
    "method": "POST",
    "path": "/api/v1/me/batch",
    "guard": "Student",
    "status": 200,
    "srs": "PROF5"
  },
  {
    "operationId": "getPublicProfile",
    "method": "GET",
    "path": "/api/v1/users/{id}",
    "guard": "Student",
    "status": 200,
    "srs": "PROF3-6 SEC7"
  },
  {
    "operationId": "listUserResources",
    "method": "GET",
    "path": "/api/v1/users/{id}/resources",
    "guard": "Student",
    "status": 200,
    "srs": "PROF6 RES1 PER4"
  },
  {
    "operationId": "createSupport",
    "method": "POST",
    "path": "/api/v1/me/support-requests",
    "guard": "Appeal",
    "status": 201,
    "srs": "PROF5 ADM2"
  },
  {
    "operationId": "listMySupport",
    "method": "GET",
    "path": "/api/v1/me/support-requests",
    "guard": "Appeal",
    "status": 200,
    "srs": "PROF5 ADM2"
  },
  {
    "operationId": "listCampuses",
    "method": "GET",
    "path": "/api/v1/catalogue/campuses",
    "guard": "Verified",
    "status": 200,
    "srs": "CAT1 PROF1"
  },
  {
    "operationId": "listSchools",
    "method": "GET",
    "path": "/api/v1/catalogue/schools",
    "guard": "Verified",
    "status": 200,
    "srs": "CAT1 PROF1"
  },
  {
    "operationId": "listProgrammes",
    "method": "GET",
    "path": "/api/v1/catalogue/programmes",
    "guard": "Verified",
    "status": 200,
    "srs": "CAT1-2 PROF1"
  },
  {
    "operationId": "listCourses",
    "method": "GET",
    "path": "/api/v1/catalogue/courses",
    "guard": "Student",
    "status": 200,
    "srs": "CAT2-4 SRCH1-2"
  },
  {
    "operationId": "listInstructors",
    "method": "GET",
    "path": "/api/v1/catalogue/instructors",
    "guard": "Student",
    "status": 200,
    "srs": "CAT3"
  },
  {
    "operationId": "listTerms",
    "method": "GET",
    "path": "/api/v1/catalogue/terms",
    "guard": "Student",
    "status": 200,
    "srs": "CAT3"
  },
  {
    "operationId": "listResourceTypes",
    "method": "GET",
    "path": "/api/v1/catalogue/resource-types",
    "guard": "Student",
    "status": 200,
    "srs": "UPL1 ADM1"
  },
  {
    "operationId": "listOfferings",
    "method": "GET",
    "path": "/api/v1/catalogue/offerings",
    "guard": "Student",
    "status": 200,
    "srs": "CAT3-4 UPL1"
  },
  {
    "operationId": "listTags",
    "method": "GET",
    "path": "/api/v1/catalogue/tags",
    "guard": "Student",
    "status": 200,
    "srs": "UPL1 ADM1"
  },
  {
    "operationId": "getCourse",
    "method": "GET",
    "path": "/api/v1/catalogue/courses/{id}",
    "guard": "Student",
    "status": 200,
    "srs": "CAT2-4"
  },
  {
    "operationId": "createCatalogueRequest",
    "method": "POST",
    "path": "/api/v1/catalogue/requests",
    "guard": "Student",
    "status": 201,
    "srs": "CAT5 UPL6"
  },
  {
    "operationId": "listMyCatalogueRequests",
    "method": "GET",
    "path": "/api/v1/me/catalogue-requests",
    "guard": "Student",
    "status": 200,
    "srs": "CAT5 UPL6"
  },
  {
    "operationId": "catalogueQueue",
    "method": "GET",
    "path": "/api/v1/catalogue/requests/queue",
    "guard": "Reviewer",
    "status": 200,
    "srs": "CAT5 MOD1 ADM2"
  },
  {
    "operationId": "reviewCatalogueRequest",
    "method": "POST",
    "path": "/api/v1/catalogue/requests/{id}/review",
    "guard": "Reviewer",
    "status": 200,
    "srs": "CAT5 ADM2 ADM4"
  },
  {
    "operationId": "healthz",
    "method": "GET",
    "path": "/api/v1/healthz",
    "guard": "Public",
    "status": 200,
    "srs": "REL1"
  },
  {
    "operationId": "readyz",
    "method": "GET",
    "path": "/api/v1/readyz",
    "guard": "Internal",
    "status": 200,
    "srs": "REL1"
  },
  {
    "operationId": "openapi",
    "method": "GET",
    "path": "/api/v1/openapi.json",
    "guard": "Public",
    "status": 200,
    "srs": "MNT1-3"
  },
  {
    "operationId": "swagger",
    "method": "GET",
    "path": "/api/v1/docs",
    "guard": "Public",
    "status": 200,
    "srs": "MNT1-3"
  }
] as const satisfies readonly Endpoint[];
export function matchEndpoint(path: string) {
  return [...endpoints].sort((a,b) => Number(a.path.includes('{')) - Number(b.path.includes('{'))).find(e => {
    const parts = e.path.split('/'); const actual = path.split('/');
    return parts.length === actual.length && parts.every((s,i) => s.startsWith('{') ? actual[i].length > 0 : s === actual[i]);
  });
}
export function allowedMethods(path: string): string[] {
  const matched = matchEndpoint(path);
  return matched ? endpoints.filter(e => e.path === matched.path).map(e => e.method) : [];
}
