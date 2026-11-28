# `infra/kong/kong.yml`

**Purpose**: Kong declarative configuration (`deck` format). Defines services, routes, plugins, and consumers for local dev (mirrors production AKS Kong Helm values).

## Services and routes

| Kong Service | Upstream URL | Routes |
|---|---|---|
| `identity-catalogue` | `http://identity-catalogue:8081` | `/api/profiles/*`, `/api/catalogue/*`, `/api/support/*`, `/api/admin/catalogue/*`, `/api/admin/support/*` |
| `resource` | `http://resource:8082` | `/api/resources/*` |
| `moderation-search` | `http://moderation-search:8083` | `/api/search/*`, `/api/moderation/*`, `/api/admin/audit-log` |
| `frontend` | `http://frontend:3000` | `/` (all other routes — SSR pages) |

## Plugins applied globally

| Plugin | Config |
|---|---|
| `jwt` | Verifies HS256 Supabase JWTs; rejects requests missing or with invalid tokens on `/api/*` routes; `/health/*` routes bypass |
| `rate-limiting` | Redis policy; 60 req/min/IP on `/api/search`; 5 req/min/IP on `/api/auth` (via Supabase Auth proxy if added) |
| `response-transformer` | Adds `X-Request-ID` to all responses |
| `cors` | Allows `http://localhost:3000` in dev, production domain in prod |
| `gzip` | Compresses responses > 1 KB (PER4) |
| `proxy-cache` | Optional: caches `GET /api/catalogue/*` for 60 s (catalogue changes are rare) |

## Notes
- In production (AKS) Kong is deployed via Helm chart with values overriding these; the declarative config is the source of truth.
- Kong's admin API (`8001`) is bound to loopback only and is never exposed publicly.
