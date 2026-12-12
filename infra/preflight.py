#!/usr/bin/env python3
"""Fail closed on remote addresses and insufficient free space. Never print values."""
import json
from pathlib import Path
import re
import shutil
import sys
from urllib.parse import urlsplit


def load(path):
    values = {}
    for line in path.read_text().splitlines():
        if line and not line.startswith('#'):
            key, value = line.split('=', 1)
            values[key] = value
    return values


def validate(values):
    exact = {'NEXT_DATABASE_URL': ('postgres', 'nustverse_api', 'postgresql'), 'FILE_CHECK_DATABASE_URL': ('postgres', 'nustverse_scanner', 'postgresql'), 'NOTIFICATION_DATABASE_URL': ('postgres', 'nustverse_notification', 'postgresql'), 'CONTENT_CHECK_DATABASE_URL': ('postgres', 'nustverse_content_check', 'postgresql'), 'AUTH_DATABASE_URL': ('postgres', 'supabase_auth_admin', 'postgresql'), 'SUPABASE_URL': ('auth-proxy', None, 'http'), 'REDIS_URL': ('redis', None, 'redis'), 'NATS_URL': ('nats', None, 'nats'), 'MINIO_ENDPOINT_URL': ('minio', None, 'http'), 'STORAGE_PUBLIC_ENDPOINT': ('127.0.0.1', None, 'http'), 'SUPABASE_JWT_ISSUER': ('127.0.0.1', None, 'http'), 'AUTH_CONFIRM_REDIRECT_URL': ('127.0.0.1', None, 'http')}
    for key, (host, user, scheme) in exact.items():
        url = urlsplit(values.get(key, ''))
        if url.hostname != host or url.scheme != scheme or (user and url.username != user):
            raise ValueError(key)
    for key, wanted in {'APP_ENV': 'local', 'CONTENT_CHECK_PROVIDER': 'local', 'SMTP_HOST': 'mailpit', 'SMTP_PORT': '1025', 'SMTP_USE_TLS': 'false', 'DB_REQUIRE_TLS': 'false', 'STORAGE_ENDPOINT': 'minio:9000', 'CLAMAV_ADDR': 'clamav:3310', 'REDIS_HOST': 'redis', 'SUPABASE_JWKS_URL': ''}.items():
        if values.get(key) != wanted:
            raise ValueError(key)
    for origin in values['CORS_ALLOWED_ORIGINS'].split(','):
        if urlsplit(origin).hostname not in ('127.0.0.1', 'localhost'):
            raise ValueError('CORS_ALLOWED_ORIGINS')
    for key, value in values.items():
        if '<' in value or '>' in value or '\n' in value or '\r' in value:
            raise ValueError(key)
    values.setdefault('STORAGE_AVATAR_BUCKET', 'avatars')
    for key in ('STORAGE_QUARANTINE_BUCKET', 'STORAGE_CLEAN_BUCKET', 'STORAGE_AVATAR_BUCKET'):
        if not re.fullmatch('[a-z0-9][a-z0-9-]{1,61}[a-z0-9]', values[key]):
            raise ValueError(key)
    for key in ('POSTGRES_PASSWORD', 'AUTH_DB_PASSWORD', 'NEXT_DB_PASSWORD', 'FILE_CHECK_DB_PASSWORD', 'NOTIFICATION_DB_PASSWORD', 'CONTENT_CHECK_DB_PASSWORD', 'REDIS_PASSWORD', 'NATS_PASSWORD'):
        if not re.fullmatch('[a-zA-Z0-9_-]{32,128}', values[key]):
            raise ValueError(key)
    if not values.get('MINIO_CONTENT_ACCESS_KEY') or not re.fullmatch('[a-zA-Z0-9_-]{32,128}', values.get('MINIO_CONTENT_SECRET_KEY', '')):
        raise ValueError('MINIO content check credentials')
    buckets = [values[key] for key in ('STORAGE_QUARANTINE_BUCKET', 'STORAGE_CLEAN_BUCKET', 'STORAGE_AVATAR_BUCKET')]
    if len(set(buckets)) != len(buckets):
        raise ValueError('bucket collision')


if __name__ == '__main__':
    try:
        root = Path(__file__).resolve().parent
        validate(load(root / '.env.local'))
        # Enough headroom for a single multi-stage build. Recheck between image pulls.
        if sys.argv[1:] not in ([], ['--runtime']):
            raise ValueError('usage: preflight.py [--runtime]')
        required_mib = 2560 if '--runtime' in sys.argv else 1536
        if shutil.disk_usage(root).free < required_mib * 1024**2:
            raise ValueError('insufficient free disk for this local build/runtime profile')
        print('Local address guard and disk budget passed')
    except (OSError, ValueError, KeyError) as error:
        print('Preflight failed: ' + (str(error) if isinstance(error, (ValueError, KeyError)) else 'local env unavailable'), file=sys.stderr)
        sys.exit(1)
