# `infra/kong/plugins/rate-limiting.yml`

Reference for the identical stanzas in kong.yml.md, not an independent !include.
Kong uses a 300 requests/minute/IP global API safety net and a 60/minute/IP override
on /api/v1/search and /api/v1/search/suggestions. The Go default limiter is 120/minute,
with its own search/download policy. These are separate enforcement layers.
Supabase GoTrue handles login throttling directly. No auth proxy is specified.

Both gateway policies use policy=redis, limit_by=ip, redis_timeout=2000,
fault_tolerant=true, hide_client_headers=false and redis_ssl_verify=true.
Render REDIS_HOST (redis), REDIS_PORT (6379), REDIS_PASSWORD, REDIS_DB (0),
and REDIS_TLS (false locally). Go uses REDIS_ADDR=redis:6379 with the same host/port;
REDIS_TLS is shared by the gateway and Go clients.
Deployment must set KONG_TRUSTED_IPS to trusted ingress CIDRs only and
KONG_REAL_IP_HEADER=X-Forwarded-For. Never trust all public IPs by default.
Internal hooks/probes and the frontend are not public gateway routes.

Redis failures allow the request to reach backend enforcement. 429 includes
Retry-After and rate headers; frontend ApiError handles Kong's {message} response.
The daily 15-new-upload limit is separately enforced by app_private.submit_resource
and upload_daily_usage in Asia/Karachi, not by an IP limiter.
Tests check local Redis-backed throttling, isolated client IPs, Retry-After, outage
behavior and direct probe availability. No live services are used in this phase.
