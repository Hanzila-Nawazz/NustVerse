#!/usr/bin/env python3
"""Create disposable local credentials and mount the unchanged migration files."""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[3]
NAMESPACE = "nustverse"


def kubectl(context, *args, payload=None, capture=False):
    return subprocess.run(
        ["kubectl", "--context", context, "-n", NAMESPACE, *args],
        check=True, input=payload, capture_output=capture,
    ).stdout


def apply(context, manifest):
    kubectl(context, "apply", "--server-side", "--field-manager=nustverse-bootstrap", "-f", "-", payload=manifest)


def token():
    return secrets.token_urlsafe(32)


def anon_key(key):
    header = base64.urlsafe_b64encode(b'{"alg":"HS256","typ":"JWT"}').rstrip(b"=")
    body = base64.urlsafe_b64encode(b'{"role":"anon"}').rstrip(b"=")
    message = header + b"." + body
    signature = hmac.new(key.encode(), message, hashlib.sha256).digest()
    return (message + b"." + base64.urlsafe_b64encode(signature).rstrip(b"=")).decode()


def put_secret(context, name, **values):
    manifest = json.dumps({
        "apiVersion": "v1", "kind": "Secret", "metadata": {"namespace": NAMESPACE, "name": name},
        "type": "Opaque",
        "data": {key: base64.b64encode(value.encode()).decode() for key, value in values.items()},
    }).encode()
    apply(context, manifest)


def configure(context):
    key = token()
    auth_db_password = token()
    db_admin = {
        "POSTGRES_PASSWORD": token(), "AUTH_DB_PASSWORD": auth_db_password,
    }
    for name, variable_prefix, role, storage_user in (
        ("next-api", "NEXT", "nustverse_api", "api"),
        ("file-check-worker", "FILE_CHECK", "nustverse_scanner", "scan"),
        ("content-check-worker", "CONTENT_CHECK", "nustverse_content_check", "content"),
        ("notification-worker", "NOTIFICATION", "nustverse_notification", None),
    ):
        password = token()
        db_admin[f"{variable_prefix}_DB_PASSWORD"] = password
        values = {"DATABASE_URL": f"postgresql://{role}:{password}@postgres:5432/postgres?sslmode=disable"}
        if storage_user:
            values.update(STORAGE_ACCESS_KEY=storage_user, STORAGE_SECRET_KEY=token())
        if name == "next-api":
            values.update(
                SUPABASE_ANON_KEY=anon_key(key), SUPABASE_JWT_SECRET=key,
                SUPABASE_AUTH_HOOK_SECRET="v1,whsec_" + base64.b64encode(secrets.token_bytes(32)).decode(),
            )
        put_secret(context, "nustverse-" + name, **values)
    put_secret(context, "local-gotrue", GOTRUE_JWT_SECRET=key,
               GOTRUE_DB_DATABASE_URL=f"postgresql://supabase_auth_admin:{auth_db_password}@postgres:5432/postgres?sslmode=disable")
    put_secret(context, "kong-auth", SUPABASE_JWT_SECRET=key)
    put_secret(context, "proxy-auth", TRUSTED_PROXY_SECRET=token())
    redis = token()
    put_secret(context, "redis-auth", REDIS_PASSWORD=redis, REDIS_URL=f"rediss://:{redis}@redis:6379/0")
    nats = token()
    put_secret(context, "nats-auth", NATS_USER="nustverse", NATS_PASSWORD=nats, NATS_URL=f"tls://nustverse:{nats}@nats:4222")
    put_secret(context, "minio-root", MINIO_ROOT_USER="nustverse-root", MINIO_ROOT_PASSWORD=token())
    put_secret(context, "minio-backup-auth", MINIO_BACKUP_ACCESS_KEY="backup-reader", MINIO_BACKUP_SECRET_KEY=token())
    put_secret(context, "smtp-auth", SMTP_FROM_ADDR="noreply@nustverse.test")
    put_secret(context, "local-db-admin", **db_admin)


def main():
    context = os.environ["KUBE_CONTEXT"]
    if not context.startswith("kind-"):
        sys.exit("Local bootstrap requires a local kind context")
    subprocess.run(["kubectl", "--context", context, "apply", "-f", ROOT / "infra/k8s/base/namespace.yml"], check=True)
    if not kubectl(context, "get", "secret", "local-db-admin", "--ignore-not-found", "-o", "name", capture=True):
        configure(context)
    for name, files in (
        ("local-db-bootstrap", ["00-auth.sh=" + str(ROOT / "infra/postgres/bootstrap.sh")]),
        ("local-db-tools", [ROOT / "infra/postgres/migrate.sh"]),
        ("local-db-sql", sorted((ROOT / "supabase/migrations").glob("*.sql"))),
    ):
        manifest = kubectl(
            context, "create", "configmap", name, *[f"--from-file={path}" for path in files],
            "--dry-run=client", "-o", "yaml", capture=True,
        )
        apply(context, manifest)


if __name__ == "__main__":
    main()
