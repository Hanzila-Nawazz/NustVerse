#!/usr/bin/env python3
"""Disposable Docker namespace only; verifies actual GoTrue schema and migration replay."""
import importlib.util
import hashlib
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'infra'))
from preflight import load, validate

spec = importlib.util.spec_from_file_location('initializer', ROOT / 'infra/init-local.py')
initializer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(initializer)
with tempfile.TemporaryDirectory() as directory:
    config = Path(directory)
    (config / '.env.example').write_bytes((ROOT / 'infra/.env.example').read_bytes())
    values = load(initializer.generate(config))
validate(values)
name = 'nustverse-infra-migration-' + secrets.token_hex(4)


def docker(args, **kw):
    return subprocess.run(['docker'] + args, capture_output=True, text=True, timeout=60, **kw)


def checked(args, **kw):
    result = docker(args, **kw)
    if result.returncode:
        details = next((line for line in result.stderr.splitlines() if line.startswith('ERROR:')), '')
        for value in values.values():
            if len(value) >= 8:
                details = details.replace(value, '[redacted]')
        raise AssertionError('Local Docker operation failed: ' + args[0] + (' ' + details if details else ''))
    return result.stdout


def query(sql):
    return checked(['exec', '-i', name, 'psql', '-X', '-Atq', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=sql).strip()


try:
    env = dict(os.environ, POSTGRES_PASSWORD=values['POSTGRES_PASSWORD'], AUTH_DB_PASSWORD=values['AUTH_DB_PASSWORD'])
    checked(['run', '-d', '--rm', '--pull=never', '--name', name, '--network', 'none', '--add-host', 'postgres:127.0.0.1', '--memory', '192m', '-e', 'POSTGRES_PASSWORD', '-e', 'AUTH_DB_PASSWORD', '-v', f'{ROOT}/infra/postgres/bootstrap.sh:/docker-entrypoint-initdb.d/auth.sh:ro', '-v', f'{ROOT}/supabase/migrations:/migrations:ro', '-v', f'{ROOT}/infra/postgres/migrate.sh:/migrate.sh:ro', 'postgres:17.12-alpine', 'postgres', '-c', 'shared_buffers=16MB'], env=env)
    for _ in range(100):
        if docker(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']).returncode == 0:
            break
        time.sleep(0.1)
    else:
        raise AssertionError('Disposable PostgreSQL startup failed')
    auth_env = dict(os.environ, GOTRUE_DB_DATABASE_URL=values['AUTH_DATABASE_URL'].replace('@postgres:', '@127.0.0.1:'), GOTRUE_JWT_SECRET=values['SUPABASE_JWT_SECRET'])
    checked(['run', '--rm', '--pull=never', '--memory', '128m', '--network', 'container:' + name, '-e', 'GOTRUE_DB_DATABASE_URL', '-e', 'GOTRUE_DB_DRIVER=postgres', '-e', 'GOTRUE_JWT_SECRET', '-e', 'API_EXTERNAL_URL=http://127.0.0.1', '-e', 'GOTRUE_SITE_URL=http://127.0.0.1', 'public.ecr.aws/supabase/gotrue:v2.198.0', 'auth', 'migrate'], env=auth_env)
    run_env = dict(os.environ, PGHOST='postgres', PGDATABASE='postgres', PGUSER='postgres', PGPASSWORD=values['POSTGRES_PASSWORD'], **{k: values[k] for k in ['NEXT_DB_PASSWORD', 'FILE_CHECK_DB_PASSWORD', 'NOTIFICATION_DB_PASSWORD', 'CONTENT_CHECK_DB_PASSWORD']})
    args = ['exec', '-i']
    for key in ['PGHOST', 'PGDATABASE', 'PGUSER', 'PGPASSWORD', 'NEXT_DB_PASSWORD', 'FILE_CHECK_DB_PASSWORD', 'NOTIFICATION_DB_PASSWORD', 'CONTENT_CHECK_DB_PASSWORD']:
        args += ['-e', key]
    args += [name, 'sh', '/migrate.sh']
    first = docker(args, env=run_env)
    migrations = sorted((ROOT / 'supabase/migrations').glob('*.sql'))
    count = query('SELECT count(*) FROM supabase_migrations.schema_migrations;')
    if count != str(len(migrations)):
        # Print only syntax diagnostics, never psql statements or credentials.
        if 'syntax error' in first.stderr:
            raise AssertionError('Migration runner SQL syntax error')
        errors = [line for line in first.stderr.splitlines() if 'ERROR:' in line]
        for error in errors:
            for value in values.values():
                if len(value) >= 8:
                    error = error.replace(value, '[redacted]')
            print(error, file=sys.stderr)
        raise AssertionError('Migration history count mismatch')
    tables = query("SELECT count(*) FROM pg_tables WHERE schemaname='public';")
    assert tables == '45', f'Expected 45 public tables, found {tables}'
    for migration in migrations:
        version = migration.name.split('_')[0]
        checksum = query(f"SELECT encode(sha256(convert_to(statements[1],'UTF8')),'hex') FROM supabase_migrations.schema_migrations WHERE version='{version}';")
        assert checksum == hashlib.sha256(migration.read_bytes()).hexdigest(), 'Stored migration checksum mismatch'
    second = docker(args, env=run_env)
    roles = query("SELECT count(*) FROM pg_roles WHERE rolname IN ('nustverse_api','nustverse_scanner','nustverse_notification','nustverse_content_check');")
    if roles == '0':
        assert first.returncode and second.returncode, 'Missing runtime roles must fail closed'
    else:
        assert first.returncode == second.returncode == 0, 'Approved runtime bootstrap failed'
    # Exercise SQL replay independently of the ledger skip, with hosted-style runtime ACLs.
    query('REVOKE USAGE ON SCHEMA auth FROM nustverse_api,nustverse_scanner,nustverse_notification,nustverse_content_check;')
    query((ROOT / 'supabase/tests/azure_identity_policy.sql').read_text())
    query((ROOT / 'supabase/migrations/20261206000400_add_runtime_auth_lookup.sql').read_text())
    query((ROOT / 'infra/tests/runtime-access.sql').read_text())
    query((ROOT / 'supabase/tests/domain_school_lock.sql').read_text())
    query((ROOT / 'supabase/tests/private_signup_hook.sql').read_text())
    query((ROOT / 'supabase/tests/content_checks.sql').read_text())
    query((ROOT / 'supabase/tests/resource_workflow.sql').read_text())
    assert query("SELECT count(*) FROM information_schema.role_table_grants WHERE grantee IN ('anon','authenticated','service_role') AND table_schema='public';") == '0'
    print(f'PASS: official Auth schema, {len(migrations)} atomic migrations/checksums, idempotent replay, closed browser grants and runtime-role gate')
except Exception as error:
    print('FAIL: ' + (str(error) if isinstance(error, AssertionError) else type(error).__name__), file=sys.stderr)
    sys.exit(1)
finally:
    docker(['rm', '-f', name])
