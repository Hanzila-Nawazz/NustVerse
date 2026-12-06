#!/usr/bin/env python3
"""Offline DB-less Kong renderer. Inputs are JSON (a subset of YAML)."""
import copy
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.parse import urlsplit


def required(env, key):
    value = env.get(key, "")
    if not value or "<" in value or ">" in value:
        raise ValueError(key)
    return value


def port(env, key, default):
    value = int(env.get(key, default))
    if not 1 <= value <= 65535:
        raise ValueError(key)
    return value


def origins(env):
    values = required(env, "CORS_ALLOWED_ORIGINS").split(",")
    for value in values:
        u = urlsplit(value)
        if u.port is not None and not 1 <= u.port <= 65535:
            raise ValueError("CORS_ALLOWED_ORIGINS")
        if u.scheme not in ("http", "https") or not u.hostname or u.path or u.query or u.fragment or u.username or value.endswith("/"):
            raise ValueError("CORS_ALLOWED_ORIGINS")
    return values


def build(env, directory=None):
    directory = Path(directory or Path(__file__).parent)
    config = json.loads((directory / "kong.yml").read_text())
    jwt = json.loads((directory / "plugins/jwt.yml").read_text())
    rate = json.loads((directory / "plugins/rate-limiting.yml").read_text())
    issuer = required(env, "SUPABASE_JWT_ISSUER")
    u = urlsplit(issuer)
    if u.scheme not in ("http", "https") or not u.hostname or u.username or u.query or u.fragment:
        raise ValueError("SUPABASE_JWT_ISSUER")
    algorithm = required(env, "KONG_JWT_ALGORITHM")
    credentials = []
    if algorithm == "HS256" and env.get("APP_ENV") == "local":
        secret = required(env, "SUPABASE_JWT_SECRET")
        if len(secret) < 32:
            raise ValueError("SUPABASE_JWT_SECRET")
        jwt["config"]["key_claim_name"] = "iss"
        credentials.append({"key": issuer, "algorithm": "HS256", "secret": secret})
    elif algorithm == "RS256":
        jwt["config"]["key_claim_name"] = "kid"
        keys = json.loads(required(env, "KONG_JWT_PUBLIC_KEYS_JSON"))
        if not isinstance(keys, dict) or not keys:
            raise ValueError("KONG_JWT_PUBLIC_KEYS_JSON")
        for kid, pem in keys.items():
            if not re.fullmatch(r"[\w-]{1,128}", kid) or not isinstance(pem, str) or not pem.startswith("-----BEGIN PUBLIC KEY-----\n") or not pem.rstrip().endswith("-----END PUBLIC KEY-----"):
                raise ValueError("KONG_JWT_PUBLIC_KEYS_JSON")
            credentials.append({"key": kid, "algorithm": "RS256", "rsa_public_key": pem})
    else:
        raise ValueError("KONG_JWT_ALGORITHM")
    redis_host = required(env, "REDIS_HOST")
    if not re.fullmatch(r"[a-zA-Z0-9.-]+", redis_host):
        raise ValueError("REDIS_HOST")
    tls = env.get("REDIS_TLS", "false")
    if tls not in ("true", "false"):
        raise ValueError("REDIS_TLS")
    db = int(env.get("REDIS_DB", "0"))
    if not 0 <= db <= 15:
        raise ValueError("REDIS_DB")
    rate["config"]["redis"] = dict(host=redis_host, port=port(env, "REDIS_PORT", "6379"), password=required(env, "REDIS_PASSWORD"), database=db, ssl=tls == "true", ssl_verify=tls == "true", timeout=2000)
    config["consumers"] = [{"username": "supabase-auth", "jwt_secrets": credentials}]
    routes = []
    ceiling = int(env.get("KONG_API_IP_CEILING", "1200"))
    if not 1 <= ceiling <= 60000:
        raise ValueError("KONG_API_IP_CEILING")

    def route(name, paths, methods=None, priority=0, protected=False, rpm=None, plugins=None):
        obj = {"name": name, "paths": paths, "regex_priority": priority, "strip_path": False, "preserve_host": False, "plugins": plugins or []}
        if methods:
            obj["methods"] = methods
        if protected:
            obj["plugins"].append(copy.deepcopy(jwt))
        if rpm:
            limiter = copy.deepcopy(rate)
            limiter["config"]["minute"] = rpm
            obj["plugins"].append(limiter)
        routes.append(obj)

    # Optional slash and suffix matching block Next's trailing-slash redirect and path variants.
    route("blocked-internal", [r"~/api/v1/(?:auth/hooks(?:/|$)|readyz(?:/|$))"], priority=100, plugins=[{"name": "cors", "config": {"origins": [], "preflight_continue": True}}, {"name": "request-termination", "config": {"status_code": 404, "message": "Not found"}}])
    route("auth-public", [r"~/api/v1/auth/(?:register|login|refresh|verify|resend|password-reset)/?$"], ["POST"], 90, rpm=ceiling)
    route("auth-domains", [r"~/api/v1/auth/allowed-domains/?$"], ["GET"], 90, rpm=ceiling)
    route("public-method-fallback", [r"~/api/v1/auth/(?:register|login|refresh|verify|resend|password-reset|allowed-domains)/?$", r"~/api/v1/(?:healthz|openapi\.json|docs)/?$", r"~/api/docs/?$"], priority=85, rpm=120)
    route("health-public", [r"~/api/v1/healthz/?$"], ["GET"], 90)
    route("operations-public", [r"~/api/v1/(?:openapi\.json|docs)/?$", r"~/api/docs/?$"], ["GET"], 90, rpm=120)
    route("search-protected", [r"~/api/v1/search(?:/suggestions)?/?$"], ["GET"], 80, True, ceiling)
    route("protected-api", [r"~/api/v1(?:/|$)"], priority=0, protected=True, rpm=ceiling)
    config["services"][0]["routes"] = routes
    proxy_secret = required(env, "TRUSTED_PROXY_SECRET")
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", proxy_secret):
        raise ValueError("TRUSTED_PROXY_SECRET")
    config["plugins"] = [
        {"name": "cors", "config": {"origins": origins(env), "methods": ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], "headers": ["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"], "exposed_headers": ["X-Request-ID", "Retry-After", "RateLimit-Limit", "RateLimit-Remaining", "RateLimit-Reset"], "credentials": False, "max_age": 600, "preflight_continue": False}},
        {"name": "post-function", "config": {"access": [
            'kong.service.request.set_header("x-real-ip", kong.client.get_ip())\n'
            'kong.service.request.clear_header("x-forwarded-for")\n'
            'kong.service.request.set_header("x-nustverse-proxy-secret", "' + proxy_secret + '")\n'
            'for _, h in ipairs({"x-consumer-id", "x-consumer-username", "x-consumer-custom-id", "x-credential-identifier"}) do kong.service.request.clear_header(h) end'
        ], "header_filter": ['if kong.response.get_status() == 500 and kong.response.get_source() ~= "service" then kong.response.set_status(503) end']}},
        {"name": "response-transformer", "config": {"remove": {"headers": ["Server", "Via", "X-Kong-Upstream-Latency", "X-Kong-Proxy-Latency"]}, "add": {"headers": ["Cache-Control:no-store", "X-Content-Type-Options:nosniff"]}}},
    ]
    if env.get("KONG_STORAGE_HOST"):
        api_host = required(env, "KONG_API_HOST")
        storage_host = required(env, "KONG_STORAGE_HOST")
        if api_host == storage_host or any(
            not re.fullmatch(r"[a-z0-9]+(?:[a-z0-9.-]*[a-z0-9])?", host)
            for host in (api_host, storage_host)
        ):
            raise ValueError("Kong API and storage hosts must be distinct")
        for api_route in routes:
            api_route["hosts"] = [api_host]
        for plugin in config["plugins"]:
            plugin["service"] = "next-api"
        storage_url = required(env, "KONG_STORAGE_UPSTREAM")
        if storage_url != "https://minio:9000":
            raise ValueError("KONG_STORAGE_UPSTREAM")
        # A SigV4 URL binds the incoming Host, object path and method.
        storage_routes = []
        object_key = r"[a-f0-9-]{36}/[a-f0-9-]{36}"
        for name, bucket, key, methods in (
            ("storage-put", "quarantine", object_key, ["PUT", "OPTIONS"]),
            ("storage-get", "resources", object_key + r"(?:/[a-f0-9-]{36})?", ["GET", "OPTIONS"]),
        ):
            storage_routes.append({
                "name": name,
                "hosts": [storage_host],
                "paths": [f"~/{bucket}/{key}$"],
                "methods": methods,
                "strip_path": False,
                "preserve_host": True,
                "request_buffering": False,
                "response_buffering": False,
            })
        ca_certificate = Path(required(env, "KONG_STORAGE_CA_FILE")).read_text()
        if not re.fullmatch(r"-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]+-----END CERTIFICATE-----\s*", ca_certificate):
            raise ValueError("KONG_STORAGE_CA_FILE")
        ca_id = "571f2ebe-f92b-4dcb-8d94-c7cdc185593d"
        config["ca_certificates"] = [{"id": ca_id, "cert": ca_certificate}]
        config["services"].append({
            "name": "signed-storage", "url": storage_url, "tls_verify": True, "ca_certificates": [ca_id],
            "connect_timeout": 5000, "read_timeout": 30000, "write_timeout": 30000,
            "retries": 0, "routes": storage_routes,
        })
    return config


def write(config, output):
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=output.parent)
    try:
        with os.fdopen(fd, "w") as handle:
            json.dump(config, handle)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(name, 0o600)
        # Compose uses the official Kong uid. Only root and that uid can read the file.
        if os.geteuid() == 0:
            os.chown(name, 1001, 1001)
        os.replace(name, output)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def main():
    try:
        if len(sys.argv) != 2:
            raise ValueError("output path required")
        write(build(os.environ), sys.argv[1])
    except (ValueError, OSError, KeyError, TypeError):
        print("Kong configuration rejected; check required environment and templates", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
