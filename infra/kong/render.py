#!/usr/bin/env python3
"""Render the DB-less Kong configuration and load configured public signing keys."""
import base64
from contextlib import closing
import copy
from http.client import HTTPConnection, HTTPException, HTTPSConnection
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


def fetch_jwks(url):
    connection = HTTPSConnection if url.scheme == "https" else HTTPConnection
    with closing(connection(url.hostname, url.port, timeout=10)) as client:
        client.request("GET", url.path or "/", headers={"Accept": "application/json"})
        response = client.getresponse()
        if response.status != 200:
            raise ValueError("SUPABASE_JWKS_URL")
        body = response.read(65537)
        if len(body) > 65536:
            raise ValueError("SUPABASE_JWKS_URL")
    return json.loads(body)


def public_pem(jwk, algorithm):
    from cryptography.hazmat.primitives.asymmetric import ec, rsa
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

    def number(field, size=None):
        value = jwk.get(field)
        if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", value):
            raise ValueError("Invalid public JWK parameter")
        raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
        if size is not None and len(raw) != size:
            raise ValueError("Invalid public JWK parameter size")
        return int.from_bytes(raw, "big")

    if algorithm == "ES256":
        key = ec.EllipticCurvePublicNumbers(number("x", 32), number("y", 32), ec.SECP256R1()).public_key()
    else:
        key = rsa.RSAPublicNumbers(number("e"), number("n")).public_key()
        if key.key_size < 2048:
            raise ValueError("RSA signing key must be at least 2048 bits")
    return key.public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo).decode("ascii")


def jwt_credentials(env):
    local = env.get("APP_ENV") == "local"
    issuer = urlsplit(required(env, "SUPABASE_JWT_ISSUER"))
    schemes = ("http", "https") if local else ("https",)
    if issuer.scheme not in schemes or not issuer.hostname or issuer.username is not None or issuer.query or issuer.fragment:
        raise ValueError("SUPABASE_JWT_ISSUER")
    algorithms = [value.strip() for value in env.get("SUPABASE_JWT_ALGORITHMS", "ES256").split(",")]
    if set(algorithms) - {"ES256", "RS256"} or len(set(algorithms)) != len(algorithms):
        raise ValueError("SUPABASE_JWT_ALGORITHMS")
    secret = env.get("SUPABASE_JWT_SECRET")
    if local and not env.get("SUPABASE_JWKS_URL"):
        if len(required(env, "SUPABASE_JWT_SECRET")) < 32:
            raise ValueError("SUPABASE_JWT_SECRET")
        return "iss", [{"key": env["SUPABASE_JWT_ISSUER"], "algorithm": "HS256", "secret": secret}]
    if secret is not None:
        raise ValueError("SUPABASE_JWT_SECRET")

    url = urlsplit(required(env, "SUPABASE_JWKS_URL"))
    if url.scheme not in schemes or not url.hostname or url.username is not None or url.query or url.fragment:
        raise ValueError("SUPABASE_JWKS_URL")
    jwks = fetch_jwks(url)
    if not isinstance(jwks, dict) or not isinstance(jwks.get("keys"), list):
        raise ValueError("Invalid JWKS")
    credentials = {}
    for jwk in jwks["keys"]:
        if not isinstance(jwk, dict):
            raise ValueError("Invalid JWK")
        operations = jwk.get("key_ops", ["verify"])
        if jwk.get("use", "sig") != "sig" or not isinstance(operations, list) or "verify" not in operations:
            continue
        if jwk.get("kty") == "EC" and jwk.get("crv") == "P-256":
            algorithm = "ES256"
        elif jwk.get("kty") == "RSA":
            algorithm = "RS256"
        else:
            continue
        if algorithm not in algorithms or jwk.get("alg", algorithm) != algorithm:
            continue
        kid = jwk.get("kid")
        if not isinstance(kid, str) or not kid or kid in credentials or "d" in jwk:
            raise ValueError("Invalid or duplicate public signing key")
        credentials[kid] = {"key": kid, "algorithm": algorithm, "rsa_public_key": public_pem(jwk, algorithm)}
    if not credentials:
        raise ValueError("No allowed signing keys in JWKS")
    return "kid", list(credentials.values())


def build(env, directory=None):
    directory = Path(directory or Path(__file__).parent)
    config = json.loads((directory / "kong.yml").read_text())
    jwt = json.loads((directory / "plugins/jwt.yml").read_text())
    rate = json.loads((directory / "plugins/rate-limiting.yml").read_text())
    jwt["config"]["key_claim_name"], credentials = jwt_credentials(env)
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
    route("auth-public", [r"~/api/v1/auth/(?:register|login|refresh|verify|resend|password-reset|oauth/azure/start|oauth/callback)/?$"], ["POST"], 90, rpm=ceiling)
    route("auth-domains", [r"~/api/v1/auth/allowed-domains/?$"], ["GET"], 90, rpm=ceiling)
    route("public-method-fallback", [r"~/api/v1/auth/(?:register|login|refresh|verify|resend|password-reset|oauth/azure/start|oauth/callback|allowed-domains)/?$", r"~/api/v1/(?:healthz|openapi\.json|docs)/?$", r"~/api/docs/?$"], priority=85, rpm=120)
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
        # Signed GETs cover clean resources and private profile pictures; both stay uuid-keyed.
        for name, paths, methods in (
            ("storage-put", [f"~/quarantine/{object_key}$"], ["PUT", "OPTIONS"]),
            ("storage-get", [f"~/resources/{object_key}(?:/[a-f0-9-]{{36}})?$", f"~/avatars/{object_key}$"], ["GET", "OPTIONS"]),
        ):
            storage_routes.append({
                "name": name,
                "hosts": [storage_host],
                "paths": paths,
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
    except (ValueError, OSError, KeyError, TypeError, HTTPException, ImportError):
        print("Kong configuration rejected. Check environment, templates and JWKS availability.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
