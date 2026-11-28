# `frontend/src/lib/api/identity.ts`

Optional named adapters over api/client.ts. No independent fetch, token cache or DTOs.
Import api and RequestOptions from @/lib/api/client and types from @/lib/api/types.

```ts
export const authApi: typeof api.auth;
export const profileApi: typeof api.profile;
export const catalogueApi: typeof api.catalogue;
export const adminApi: typeof api.admin;
```

Bind each export to the matching api group. Profile read/write use
GET/PUT /api/v1/me/profile; batch self-correction is POST /api/v1/me/batch with
{admission_year}; support uses /api/v1/me/support-requests. Public domain hints use
GET /api/v1/auth/allowed-domains. Catalogue requests remain in identity-catalogue.
The service routers and api/client.ts own exact signatures and route mappings.
Tests mock api groups and verify identity forwarding and unchanged ApiError propagation.
