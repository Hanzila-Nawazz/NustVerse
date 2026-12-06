# `infra/kong/plugins/rate-limiting.yml`

## Policy
Redis-backed Kong rate-limiting policy, fault_tolerant:false, hide_client_headers:false.
Public Auth mutations10/min/IP, search60/min/IP, default120/min/IP. Readiness/health probes exempt.
Next Redis limiter additionally limits signed download/preview60/min/verified actor. Namespace distinct
Kong builtin ratelimit: vs Next nustverse:rate: counters so equal policies do not halve quota. Headers Retry-After and configured rate headers;
Redis auth/TLS from env, no embedded password. Correct Kong trusted_ips points only to real ingress proxy,
real_ip_header forwarded chain validated; Next trusts only Kong's configured headers/private network.
Tests concurrent thresholds, reset, outage503, untrusted forwarded-IP spoof, per-actor signing limit.

Kong OSS emits a gateway500 when Redis fails closed. The global post-function header filter maps
gateway-generated500 to503 while preserving upstream statuses; verify this with a local Redis outage.

## Runtime settings

Kong provides the ingress IP ceiling. Next enforces per-role and operation settings with distinct Redis counters.
