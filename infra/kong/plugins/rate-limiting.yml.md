# `infra/kong/plugins/rate-limiting.yml`

## Policy
Redis-backed Kong rate-limiting policy, fault_tolerant:false, hide_client_headers:false.
Public Auth mutations10/min/IP, search60/min/IP, default120/min/IP. Readiness/health probes exempt.
Next Redis limiter additionally limits signed download/preview60/min/verified actor. Namespace distinct
kong: vs api: counters so equal policies do not halve quota. Headers Retry-After and configured rate headers;
Redis auth/TLS from env, no embedded password. Correct Kong trusted_ips points only to real ingress proxy,
real_ip_header forwarded chain validated; Next trusts only Kong's configured headers/private network.
Tests concurrent thresholds, reset, outage503, untrusted forwarded-IP spoof, per-actor signing limit.
