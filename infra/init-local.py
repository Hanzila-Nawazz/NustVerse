#!/usr/bin/env python3
"""Create local random credentials without contacting any service or replacing a file."""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sys
import time


def content_check_entries(password, storage_secret):
    return {
        'CONTENT_CHECK_DB_PASSWORD': password,
        'CONTENT_CHECK_DATABASE_URL': f'postgresql://nustverse_content_check:{password}@postgres:5432/postgres?sslmode=disable',
        'MINIO_CONTENT_ACCESS_KEY': 'content-check-local',
        'MINIO_CONTENT_SECRET_KEY': storage_secret,
        'CONTENT_CHECK_PROVIDER': 'local',
        'AZURE_CONTENT_SAFETY_ENDPOINT': '',
        'AZURE_CONTENT_SAFETY_KEY': '',
    }


def generate(directory):
    target = directory / '.env.local'
    values = {}
    for line in (directory / '.env.example').read_text().splitlines():
        if line and not line.startswith('#'):
            key, value = line.split('=', 1)
            values[key] = value
    for key in ('POSTGRES_PASSWORD', 'AUTH_DB_PASSWORD', 'NEXT_DB_PASSWORD', 'FILE_CHECK_DB_PASSWORD', 'NOTIFICATION_DB_PASSWORD', 'SUPABASE_JWT_SECRET', 'TRUSTED_PROXY_SECRET', 'REDIS_PASSWORD', 'NATS_PASSWORD', 'MINIO_ROOT_PASSWORD', 'MINIO_API_SECRET_KEY', 'MINIO_SCAN_SECRET_KEY'):
        values[key] = secrets.token_hex(24)
    values.update(MINIO_ROOT_USER='local-bootstrap', MINIO_API_ACCESS_KEY='next-api-local', MINIO_SCAN_ACCESS_KEY='scanner-local')
    values.update(content_check_entries(secrets.token_hex(24), secrets.token_hex(24)))
    for key, role, password in [('NEXT_DATABASE_URL', 'nustverse_api', 'NEXT_DB_PASSWORD'), ('FILE_CHECK_DATABASE_URL', 'nustverse_scanner', 'FILE_CHECK_DB_PASSWORD'), ('NOTIFICATION_DATABASE_URL', 'nustverse_notification', 'NOTIFICATION_DB_PASSWORD'), ('AUTH_DATABASE_URL', 'supabase_auth_admin', 'AUTH_DB_PASSWORD')]:
        values[key] = f'postgresql://{role}:{values[password]}@postgres:5432/postgres?sslmode=disable'
    values['REDIS_URL'] = f'redis://:{values["REDIS_PASSWORD"]}@redis:6379/0'
    values['NATS_URL'] = f'nats://{values["NATS_USER"]}:{values["NATS_PASSWORD"]}@nats:4222'
    values['SUPABASE_AUTH_HOOK_SECRET'] = 'v1,whsec_' + base64.b64encode(secrets.token_bytes(32)).decode()
    enc = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=')
    header = enc(json.dumps({'alg': 'HS256', 'typ': 'JWT'}).encode())
    now = int(time.time())
    body = enc(json.dumps({'role': 'anon', 'iss': values['SUPABASE_JWT_ISSUER'], 'iat': now, 'exp': now + 31536000}).encode())
    unsigned = header + b'.' + body
    values['SUPABASE_ANON_KEY'] = (unsigned + b'.' + enc(hmac.new(values['SUPABASE_JWT_SECRET'].encode(), unsigned, hashlib.sha256).digest())).decode()
    # Generic standalone aliases are unused by Compose. No placeholders remain.
    values['STORAGE_ACCESS_KEY'] = ''
    values['STORAGE_SECRET_KEY'] = ''
    fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as handle:
        handle.write('# Generated for this local Docker stack. Never commit.\n')
        handle.write('\n'.join(f'{k}={v}' for k, v in values.items()) + '\n')
    return target


def add_content_check(directory):
    target = directory / '.env.local'
    original = target.read_text()
    values = dict(line.split('=', 1) for line in original.splitlines() if line and not line.startswith('#'))
    entries = content_check_entries(
        values.get('CONTENT_CHECK_DB_PASSWORD') or secrets.token_hex(24),
        values.get('MINIO_CONTENT_SECRET_KEY') or secrets.token_hex(24),
    )
    missing = [f'{key}={value}' for key, value in entries.items() if key not in values]
    if missing:
        with target.open('a') as handle:
            handle.write(("" if original.endswith('\n') else '\n') + '\n'.join(missing) + '\n')


if __name__ == '__main__':
    directory = Path(__file__).resolve().parent
    try:
        if sys.argv[1:] == ['--add-content-check']:
            add_content_check(directory)
            print('Content-check environment entries are ready')
        elif not sys.argv[1:]:
            generate(directory)
            print('Created infra/.env.local with private random credentials')
        else:
            raise SystemExit('Usage: init-local.py [--add-content-check]')
    except FileExistsError:
        raise SystemExit('infra/.env.local already exists. Credentials were preserved.')
    except FileNotFoundError:
        raise SystemExit('Generate infra/.env.local before adding content-check credentials')
