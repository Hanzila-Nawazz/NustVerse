#!/usr/bin/env python3
"""Round-trip a read-only backup of local Compose into disposable PostgreSQL and GoTrue."""
import csv
import hashlib
import os
from pathlib import Path
import secrets
import subprocess
import tarfile
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / 'infra/k8s/base/db-backup'
POSTGRES = 'postgres:17.12-alpine'
GOTRUE = 'public.ecr.aws/supabase/gotrue:v2.198.0'


def docker(*args, stdin=None, env=None, check=True):
    result = subprocess.run(['docker', *args], input=stdin, capture_output=True,
                            text=True, timeout=90, env=env)
    if check and result.returncode:
        raise RuntimeError(f'Docker {args[0]} failed ({result.returncode})')
    return result


def sql(container, statement):
    return docker('exec', '-i', '--user', 'postgres', container, 'psql', '-XAtqw',
                  '-v', 'ON_ERROR_STOP=1', '-d', 'postgres', stdin=statement).stdout.strip()


def dump(container, directory):
    return docker('exec', '-i', '--user', 'postgres', '-e', 'BACKUP_DATABASE_URL=postgresql:///postgres',
                  '-e', 'PGSSLMODE=disable', container, 'sh', '-s', '--', f'{directory}/database.tar.gz',
                  stdin=(SCRIPTS / 'dump.sh').read_text())


def restore(container, filename, check=True):
    return docker('exec', '--user', 'postgres', '-e', 'RESTORE_DATABASE_URL=postgresql:///postgres',
                  container, 'sh', '/backup/restore.sh', f'/archives/{filename}', check=check)


def corrupt_count(directory):
    bundle = directory / 'database.tar.gz'
    with tarfile.open(bundle) as archive:
        members = {entry.name: archive.extractfile(entry).read() for entry in archive.getmembers()}
    counts = members['counts.csv'].decode().splitlines()
    index = next(i for i, row in enumerate(counts) if row.startswith('auth,users,'))
    counts[index] = 'auth,users,999999999'
    members['counts.csv'] = ('\n'.join(counts) + '\n').encode()
    checksums = ''.join(f'{hashlib.sha256(data).hexdigest()}  {name}\n'
                       for name, data in members.items() if name != 'SHA256SUMS')
    members['SHA256SUMS'] = checksums.encode()
    with tempfile.TemporaryDirectory(dir=directory) as stage:
        with tarfile.open(directory / 'bad-count.tar.gz', 'w:gz') as archive:
            for name, content in members.items():
                path = Path(stage) / name
                path.write_bytes(content)
                archive.add(path, arcname=name)


def verify_tls_dump(target, directory, owner_password):
    hostname = 'backup-test.pooler.supabase.com'
    cert = directory / 'test-cert.pem'
    key = directory / 'test-key.pem'
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                    '-subj', f'/CN={hostname}', '-addext', f'subjectAltName=DNS:{hostname}',
                    '-keyout', str(key), '-out', str(cert)], check=True, capture_output=True)
    docker('cp', str(cert), f'{target}:/tmp/backup-cert.pem')
    docker('cp', str(key), f'{target}:/tmp/backup-key.pem')
    docker('exec', target, 'chown', 'postgres:postgres', '/tmp/backup-key.pem', '/tmp/backup-cert.pem')
    docker('exec', target, 'chmod', '0600', '/tmp/backup-key.pem')
    docker('exec', target, 'chmod', '0644', '/tmp/backup-cert.pem')
    sql(target, """
        ALTER SYSTEM SET ssl_cert_file = '/tmp/backup-cert.pem';
        ALTER SYSTEM SET ssl_key_file = '/tmp/backup-key.pem';
        ALTER SYSTEM SET ssl = on;
        SELECT pg_reload_conf();
    """)
    for _ in range(50):
        if sql(target, 'SHOW ssl;') == 'on':
            break
        time.sleep(0.1)
    else:
        raise RuntimeError('Disposable PostgreSQL TLS did not start')

    args = ('exec', '-i', '--user', '10001:10001', '-e', 'BACKUP_DATABASE_URL',
            '-e', 'PGSSLMODE=verify-full', '-e', 'PGSSLROOTCERT=/tmp/backup-cert.pem',
            target, 'sh', '/backup/dump.sh')
    for host in ('wrong-name.pooler.supabase.com', hostname):
        env = dict(os.environ, BACKUP_DATABASE_URL=f'postgresql://postgres:{owner_password}@{host}:5432/postgres')
        result = docker(*args, '/tmp/verified-tls.tar.gz', env=env, check=False)
        if host != hostname:
            assert result.returncode and 'phase=dump' in result.stderr
        else:
            assert result.returncode == 0, result.stderr
    docker('cp', f'{target}:/tmp/verified-tls.tar.gz', str(directory / 'verified-tls.tar.gz'))
    with tarfile.open(directory / 'database.tar.gz') as original, tarfile.open(directory / 'verified-tls.tar.gz') as restored:
        assert original.extractfile('auth-users.csv').read() == restored.extractfile('auth-users.csv').read()
        assert original.extractfile('counts.csv').read() == restored.extractfile('counts.csv').read()


def main():
    compose = ('compose', '--env-file', str(ROOT / 'infra/.env.local'),
               '-f', str(ROOT / 'infra/docker-compose.yml'))
    source = docker(*compose, 'ps', '-q', 'postgres').stdout.strip()
    if not source or '\n' in source:
        raise RuntimeError('Start one local NustVerse Compose Postgres service first')
    if sql(source, 'SELECT pg_is_in_recovery();') != 'f':
        raise RuntimeError('Expected the local Compose primary')
    target = 'nustverse-backup-test-' + secrets.token_hex(5)
    source_dir = docker('exec', '--user', 'postgres', source, 'mktemp', '-d').stdout.strip()
    env = dict(os.environ, POSTGRES_PASSWORD=secrets.token_hex(32), AUTH_DB_PASSWORD=secrets.token_hex(32))
    try:
        with tempfile.TemporaryDirectory(prefix='nustverse-backup-') as temp:
            directory = Path(temp)
            dump(source, source_dir)
            docker('cp', f'{source}:{source_dir}/database.tar.gz', temp)
            corrupt_count(directory)
            docker('run', '-d', '--rm', '--pull=never', '--network', 'none', '--name', target,
                   '--add-host', 'backup-test.pooler.supabase.com:127.0.0.1',
                   '--add-host', 'wrong-name.pooler.supabase.com:127.0.0.1',
                   '--memory', '256m', '-e', 'POSTGRES_PASSWORD', '-e', 'AUTH_DB_PASSWORD',
                   '-v', f'{ROOT}/infra/postgres/bootstrap.sh:/docker-entrypoint-initdb.d/bootstrap.sh:ro',
                   '-v', f'{SCRIPTS}:/backup:ro', POSTGRES,
                   'postgres', '-c', 'shared_buffers=16MB', env=env)
            for _ in range(100):
                if docker('exec', target, 'pg_isready', '-h', '127.0.0.1', check=False).returncode == 0:
                    break
                time.sleep(0.1)
            else:
                raise RuntimeError('Disposable Postgres did not become ready')
            docker('exec', target, 'mkdir', '-m', '0700', '/archives')
            for filename in ('database.tar.gz', 'bad-count.tar.gz'):
                docker('cp', str(directory / filename), f'{target}:/archives/{filename}')
            docker('exec', target, 'chown', '-R', 'postgres:postgres', '/archives')
            auth_env = dict(os.environ, GOTRUE_JWT_SECRET=secrets.token_hex(32),
                            GOTRUE_DB_DATABASE_URL=(
                                f'postgresql://supabase_auth_admin:{env["AUTH_DB_PASSWORD"]}'
                                '@127.0.0.1:5432/postgres'))
            docker('run', '--rm', '--pull=never', '--network', f'container:{target}',
                   '-e', 'GOTRUE_DB_DATABASE_URL', '-e', 'GOTRUE_JWT_SECRET', '-e', 'GOTRUE_DB_DRIVER=postgres',
                   '-e', 'API_EXTERNAL_URL=http://127.0.0.1', '-e', 'GOTRUE_SITE_URL=http://127.0.0.1',
                   GOTRUE, 'auth', 'migrate', env=auth_env)
            sql(target, 'CREATE SCHEMA supabase_migrations; '
                'CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY);')
            for migration in sorted((ROOT / 'supabase/migrations').glob('*.sql')):
                version = migration.name.split('_', 1)[0]
                sql(target, f"{migration.read_text()}\nINSERT INTO supabase_migrations.schema_migrations VALUES ('{version}');")

            result = restore(target, 'bad-count.tar.gz', check=False)
            assert result.returncode and 'Row count mismatch' in result.stderr, result.stderr
            assert sql(target, 'SELECT count(*) FROM auth.users;') == '0'
            assert sql(target, 'SELECT count(*) FROM public.profiles;') == '0'
            result = restore(target, 'database.tar.gz', check=False)
            assert result.returncode == 0, result.stderr
            expected = sql(target, "SELECT count(*) FROM pg_tables WHERE schemaname IN ('public','app_private');")
            assert str(int(expected) + 1) in result.stdout.split()
            assert sql(target, '''
                SELECT count(*) FROM auth.users WHERE confirmation_token <> '' OR recovery_token <> ''
                    OR email_change_token_new <> '' OR email_change_token_current <> '' OR reauthentication_token <> '';
                SELECT count(*) FROM auth.sessions;
                SELECT count(*) FROM auth.identities i WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = i.user_id);
                SELECT count(*) FROM auth.users u WHERE deleted_at IS NULL AND email IS NOT NULL
                    AND (raw_app_meta_data->>'provider' = 'email' OR raw_app_meta_data->'providers' ? 'email')
                    AND NOT EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = u.id AND i.provider = 'email');
                SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
                    WHERE n.nspname IN ('public','app_private') AND c.contype = 'f' AND NOT c.convalidated;
            ''').splitlines() == ['0'] * 5
            result = restore(target, 'database.tar.gz', check=False)
            assert result.returncode and 'Target has existing rows' in result.stderr, result.stderr
            verify_tls_dump(target, directory, env['POSTGRES_PASSWORD'])
            with tarfile.open(directory / 'database.tar.gz') as archive:
                lines = archive.extractfile('counts.csv').read().decode().splitlines()
                counts = {(row['schema_name'], row['table_name']): int(row['row_count'])
                          for row in csv.DictReader(lines)}
            print(f'PASS: {len(counts)} table counts, {counts[("auth", "users")]} Auth users, validated '
                  'foreign keys, scrubbed tokens, rebuilt email identities, rollback, populated-target refusal '
                  'and matching-host TLS with mismatch rejection')
    finally:
        docker('rm', '-f', target, check=False)
        docker('exec', '--user', 'postgres', source, 'rm', '-rf', source_dir)


if __name__ == '__main__':
    main()
