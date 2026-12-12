#!/usr/bin/env python3
"""Real, local-only acceptance through Kong. Creates synthetic records; keeps the stack up."""
import base64
import hashlib
import datetime
import hmac
import html
import json
from pathlib import Path
import re
import secrets
import subprocess
import struct
import zlib
import xml.etree.ElementTree as ET
import sys
import time
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, build_opener, ProxyHandler
import uuid

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'infra'))
from preflight import load, validate

ENV = load(ROOT / 'infra/.env.local')
validate(ENV)
COMPOSE = ['docker', 'compose', '--env-file', str(ROOT / 'infra/.env.local'), '-f', str(ROOT / 'infra/docker-compose.yml')]
HTTP = build_opener(ProxyHandler({}))
API = 'http://127.0.0.1:8000'
CATALOGUE = 'eeeeeeee-1111-4111-8111-111111111111'


def request(path, method='GET', body=None, token=None, expected=200, headers=None, base=API):
    assert base in (API, 'http://127.0.0.1:8025', 'http://127.0.0.1:9000')
    hdr = dict(headers or {})
    if token:
        hdr['Authorization'] = 'Bearer ' + token
    raw = None
    if body is not None:
        raw = json.dumps(body).encode()
        hdr['Content-Type'] = 'application/json'
    for attempt in range(3):
        req = Request(base + path, data=raw, method=method, headers=hdr)
        try:
            response = HTTP.open(req, timeout=20)
        except HTTPError as error:
            response = error
        data = response.read()
        status = response.code
        if status == 429 and expected != 429 and attempt < 2:
            remaining = min(61, int(response.headers.get('Retry-After', '60')) + 1)
            while remaining > 0:
                interval = min(30, remaining)
                time.sleep(interval)
                remaining -= interval
            continue
        wanted = (expected,) if isinstance(expected, int) else expected
        if status not in wanted:
            raise AssertionError(f'{method} {urlsplit(path).path}: expected {wanted}, received {status}')
        try:
            data = json.loads(data)
        except (ValueError, UnicodeDecodeError):
            pass
        return data, response.headers
    raise AssertionError('rate limit did not reset')


def sql(statement, scalar=False):
    result = subprocess.run(COMPOSE + ['exec', '-T', 'postgres', 'psql', '-X', '-q', *(['-At'] if scalar else []), '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], input=statement, text=True, capture_output=True)
    if result.returncode:
        raise AssertionError('Local acceptance SQL failed')
    return result.stdout


def confirmed_account(label, domain="example.test"):
    email = f'infra-{label}-{secrets.token_hex(4)}@{domain}'
    password = secrets.token_hex(20) + 'A1'
    request('/api/v1/auth/register', 'POST', {'email': email, 'password': password}, expected=202)
    if label == 'student':
        request('/api/v1/auth/login', 'POST', {'email': email, 'password': password}, expected=401)
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        messages, _ = request('/api/v1/messages', base='http://127.0.0.1:8025')
        message = next((m for m in messages.get('messages', []) if any(t.get('Address') == email for t in m.get('To', []))), None)
        if message:
            detail, _ = request('/api/v1/message/' + message['ID'], base='http://127.0.0.1:8025')
            match = re.search(r'https?://[^\s"<>]+[?&](?:token_hash|token)=[^\s"<>]+', html.unescape(detail.get('HTML', '') + detail.get('Text', '')))
            if not match:
                raise AssertionError('Auth confirmation email has no token link')
            query = parse_qs(urlsplit(match.group(0)).query)
            token_hash = (query.get('token_hash') or query.get('token'))[0]
            assert match.group(0).startswith(ENV['AUTH_CONFIRM_REDIRECT_URL'])
            session, _ = request('/api/v1/auth/verify', 'POST', {'token_hash': token_hash, 'type': 'signup'})
            # Exercise password login too: verification returning tokens alone does not prove login.
            session, _ = request('/api/v1/auth/login', 'POST', {'email': email, 'password': password})
            return session
        time.sleep(0.5)
    raise AssertionError('Auth email not delivered to local Mailpit')


def private_ready():
    script = "fetch('http://127.0.0.1:3000/api/v1/readyz').then(async r=>{if(r.status!==200)process.exit(1);const b=await r.json();if(b.status!=='ready')process.exit(1)}).catch(()=>process.exit(1))"
    subprocess.run(COMPOSE + ['exec', '-T', 'next-api', 'node', '-e', script], check=True, capture_output=True)


def assert_stack_healthy():
    deadline = time.monotonic() + 90
    while True:
        result = subprocess.run(COMPOSE + ['ps', '--all', '--format', 'json'], capture_output=True, text=True, check=True)
        rows = [json.loads(line) for line in result.stdout.splitlines()]
        assert rows
        waiting = []
        for row in rows:
            if row['Service'] in ['kong-config', 'db-migrate', 'minio-init']:
                if row['State'] == 'exited' and row['ExitCode'] != 0:
                    raise AssertionError('Init failed: ' + row['Service'])
                if row['State'] != 'exited':
                    waiting.append(row['Service'])
            elif row['Health'] != 'healthy':
                waiting.append(row['Service'])
        if not waiting:
            break
        assert time.monotonic() < deadline, 'Containers not healthy: ' + ','.join(waiting)
        time.sleep(1)
    private_ready()
    for worker in ['file-check-worker', 'content-check-worker', 'notification-worker']:
        code = f"fetch('http://{worker}:8080/readyz').then(r=>{{if(r.status!==200)process.exit(1)}}).catch(()=>process.exit(1))"
        subprocess.run(COMPOSE + ['exec', '-T', 'next-api', 'node', '-e', code], capture_output=True, check=True)
    print(f'{len(rows)} containers healthy or successful init jobs', flush=True)


def native_auth_checks():
    code = r"""
const {randomBytes}=require('crypto');
(async()=>{
 const cases=[['weak-password',`policy-${randomBytes(4).toString('hex')}@example.test`,'abcdefgh',422],['blocked-domain',`policy-${randomBytes(4).toString('hex')}@outside.test`,randomBytes(16).toString('hex')+'A1',403]];
 for(const [label,email,password,expected]of cases){
  const r=await fetch(process.env.SUPABASE_URL+'/auth/v1/signup',{method:'POST',headers:{apikey:process.env.SUPABASE_ANON_KEY,'content-type':'application/json'},body:JSON.stringify({email,password})});
  if(r.status!==expected)throw new Error(label);
 }
})().catch(()=>{process.exitCode=1});
"""
    subprocess.run(COMPOSE + ['exec', '-T', 'next-api', 'node', '-e', code], check=True, capture_output=True)
    print('PASS: direct provider signup cannot bypass password or domain policy', flush=True)


def file_workflow(token, admin_token):
    draft, _ = request('/api/v1/resources/drafts', 'POST', {'title': 'Storage acceptance ' + secrets.token_hex(4), 'offering_id': CATALOGUE, 'resource_type_id': CATALOGUE}, token, 201)
    resource = draft['id']
    revision, _ = request(f'/api/v1/resources/{resource}/revisions', 'POST', {'content_kind': 'files', 'confirm_sharing_rights': True}, token, 201)
    revision_id = revision['id']
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    image = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 1, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b'\0' + secrets.token_bytes(3) + b'\xff')) + chunk(b'IEND', b'')
    signed, _ = request(f'/api/v1/resources/{resource}/revisions/{revision_id}/upload-urls', 'POST', {'slot': 1, 'original_name': 'local-test.png', 'byte_size': len(image), 'content_type': 'image/png'}, token, 201)
    url = signed['upload']['url']
    assert urlsplit(url).hostname == '127.0.0.1' and urlsplit(url).port == 9000
    put = Request(url, data=image, method='PUT', headers=signed['upload']['headers'])
    with HTTP.open(put, timeout=10) as response:
        assert response.status == 200
    file_id = signed['file_id']
    spare, _ = request(f'/api/v1/resources/{resource}/revisions/{revision_id}/upload-urls', 'POST', {'slot': 2, 'original_name': 'spare.png', 'byte_size': len(image), 'content_type': 'image/png'}, token, 201)
    with HTTP.open(Request(spare['upload']['url'], data=image, method='PUT', headers=spare['upload']['headers']), timeout=10) as response:
        assert response.status == 200
    spare_path = f"/api/v1/resources/{resource}/revisions/{revision_id}/files/{spare['file_id']}"
    request(spare_path, 'DELETE', token=token, expected=409)
    path = f'/api/v1/resources/{resource}/revisions/{revision_id}/files/{file_id}/complete'
    request(path, 'POST', {'session_id': signed['session_id']}, token)
    # The link still works, but a late overwrite must not reach the pinned bytes checked below.
    with HTTP.open(Request(url, data=b'\0' * len(image), method='PUT', headers=signed['upload']['headers']), timeout=10) as response:
        assert response.status == 200
    expiry = max(datetime.datetime.fromisoformat(item['expires_at'].replace('Z', '+00:00')).timestamp() for item in [signed, spare])
    wait = max(0, expiry + 1.5 - time.time())
    assert wait <= 602
    print(f'Waiting {wait:.0f}s for signed PUT expiry before removing the spare file', flush=True)
    while wait > 0:
        time.sleep(min(wait, 30))
        wait = max(0, expiry + 1.5 - time.time())
    try:
        HTTP.open(put, timeout=10)
        raise AssertionError('Expired PUT accepted')
    except HTTPError as error:
        assert error.code == 403
    request(spare_path, 'DELETE', token=token, expected=204)
    request(f'/api/v1/resources/{resource}/submit', 'POST', {'idempotency_key': str(uuid.uuid4()), 'revision_id': revision_id}, token, 202)
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        current, _ = request(f'/api/v1/resources/{resource}/manage', token=token)
        if current['status'] == 'pending_review':
            break
        assert current['status'] == 'processing', 'File pipeline failed'
        time.sleep(1)
    else:
        raise AssertionError('Real file scan did not finish')
    file = current['current_revision']['files'][0]
    assert file['storage_state'] == 'clean' and file['antivirus_result'] == 'clean' and file['check_status'] == 'passed'
    assert file['sha256'] == hashlib.sha256(image).hexdigest()
    request(f'/api/v1/resources/{resource}/files/{file_id}/download-url', 'POST', {}, token, 404)
    preview, _ = request(f'/api/v1/moderation/resources/{resource}/files/{file_id}/preview-url', 'POST', token=admin_token, expected=201)
    with HTTP.open(preview['url'], timeout=10) as response:
        assert response.read() == image
    request(f'/api/v1/moderation/resources/{resource}/review', 'POST', {'decision': 'published'}, admin_token)
    download, _ = request(f'/api/v1/resources/{resource}/files/{file_id}/download-url', 'POST', {'disposition': 'inline'}, token, 201)
    with HTTP.open(download['url'], timeout=10) as response:
        assert response.read() == image
    request(f'/api/v1/moderation/resources/{resource}/review', 'POST', {'decision': 'hidden', 'reason': 'Local synthetic acceptance cleanup'}, admin_token)
    request(f'/api/v1/admin/resources/{resource}', 'DELETE', {'reason': 'Local synthetic acceptance cleanup'}, admin_token, 204)
    try:
        HTTP.open(download['url'], timeout=10)
        raise AssertionError('Removed clean object remained downloadable')
    except HTTPError as error:
        assert error.code in (403, 404)
    print('PASS: real signed PNG PUT, expiry/finalization, ClamAV/hash, private preview, publication/download and audited removal', flush=True)


def main():
    assert_stack_healthy()
    sql((ROOT / 'infra/tests/seed.sql').read_text())
    native_auth_checks()
    request('/api/v1/healthz')
    spec, _ = request('/api/v1/openapi.json')
    request('/api/v1/docs')
    operations = sum(1 for methods in spec['paths'].values() for m in methods if m.lower() in ['get', 'put', 'post', 'patch', 'delete'])
    assert operations == 114
    request('/', expected=404)
    for path in ['/api/v1/readyz', '/api/v1/readyz/', '/api/v1/auth/hooks/before-user-created']:
        for method in ['GET', 'POST', 'OPTIONS']:
            request(path, method, expected=404)
    for path, methods in spec['paths'].items():
        if path.startswith('/api/v1/auth/') or path in ['/api/v1/healthz', '/api/v1/readyz', '/api/v1/openapi.json', '/api/v1/docs']:
            continue
        concrete = re.sub(r'\{[^}]+\}', CATALOGUE, path)
        for method in methods:
            if method.lower() in ['get', 'put', 'post', 'patch', 'delete']:
                request(concrete, method.upper(), expected=401)
    _, cors = request('/api/v1/resources/drafts', 'OPTIONS', headers={'Origin': ENV['CORS_ALLOWED_ORIGINS'].split(',')[0], 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type'})
    assert cors.get('Access-Control-Allow-Origin') == ENV['CORS_ALLOWED_ORIGINS'].split(',')[0]
    request('/api/v1/auth/register', 'POST', {'email': 'blocked@outside.test', 'password': 'LocalPassword123'}, expected=422)
    domains, _ = request('/api/v1/auth/allowed-domains')
    assert 'example.test' in domains['domains']
    student = confirmed_account('student')
    admin = confirmed_account('reviewer')
    token = student['access_token']
    admin_token = admin['access_token']
    for access, name in [(token, 'Local synthetic student'), (admin_token, 'Local synthetic reviewer')]:
        request('/api/v1/me/profile', 'PUT', {'display_name': name, 'programme_id': CATALOGUE, 'admission_year': 2026, 'show_section': False, 'show_residence': False}, access)
    admin_id = str(uuid.UUID(admin['user']['id']))
    sql(f"BEGIN; INSERT INTO public.user_roles(user_id,role_code,granted_by) VALUES ('{admin_id}','administrator','{admin_id}'); INSERT INTO public.audit_log(actor_id,entity_type,entity_id,action,reason) VALUES ('{admin_id}','user','{admin_id}','local_bootstrap','Synthetic local infrastructure acceptance'); COMMIT;")
    request('/api/v1/catalogue/campuses', token=token)
    request('/api/v1/admin/stats', token=token, expected=403)
    request('/api/v1/admin/stats', token=admin_token)
    draft, _ = request('/api/v1/resources/drafts', 'POST', {'title': 'Local infrastructure acceptance ' + secrets.token_hex(3), 'offering_id': CATALOGUE, 'resource_type_id': CATALOGUE}, token, 201)
    resource = draft['id']
    revision, _ = request(f'/api/v1/resources/{resource}/revisions', 'POST', {'content_kind': 'link', 'link_url': 'https://example.test/academic-reference', 'confirm_sharing_rights': True}, token, 201)
    submitted, _ = request(f'/api/v1/resources/{resource}/submit', 'POST', {'idempotency_key': str(uuid.uuid4()), 'revision_id': revision['id']}, token, 202)
    assert submitted['resource']['status'] in ('processing', 'pending_review')
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        current, _ = request(f'/api/v1/resources/{resource}/manage', token=token)
        if current['status'] == 'pending_review':
            break
        assert current['status'] == 'processing'
        time.sleep(1)
    else:
        raise AssertionError('NATS scanner job did not complete')
    request(f'/api/v1/moderation/resources/{resource}/review', 'POST', {'decision': 'published'}, admin_token)
    result, _ = request('/api/v1/search?q=infrastructure', token=token)
    assert any(row['id'] == resource for row in result['items'])
    request(f'/api/v1/resources/{resource}/bookmark', 'PUT', token=token, expected=(200, 204))
    request(f'/api/v1/resources/{resource}/helpful', 'PUT', token=token, expected=(200, 204))
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        notices, _ = request('/api/v1/me/notifications/unread-count', token=token)
        if notices['unread_count'] > 0:
            break
        time.sleep(1)
    else:
        raise AssertionError('NATS notification delivery did not complete')
    file_workflow(token, admin_token)
    # Expired and tampered signatures must fail at the gateway before reaching Next.
    request('/api/v1/me/profile', token=token[:-8] + 'invalidx', expected=401)
    enc = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=')
    claims = {'iss': ENV['SUPABASE_JWT_ISSUER'], 'aud': 'authenticated', 'sub': student['user']['id'], 'iat': int(time.time()) - 100, 'exp': int(time.time()) - 1}
    unsigned = enc(b'{"alg":"HS256","typ":"JWT"}') + b'.' + enc(json.dumps(claims).encode())
    expired = unsigned + b'.' + enc(hmac.new(ENV['SUPABASE_JWT_SECRET'].encode(), unsigned, hashlib.sha256).digest())
    request('/api/v1/me/profile', token=expired.decode(), expected=401)
    request('/api/v1/me/profile?jwt=' + token, expected=401)
    request('/quarantine/unknown', base='http://127.0.0.1:9000', expected=403)
    request('/resources/unknown', base='http://127.0.0.1:9000', expected=403)
    assert_stack_healthy()
    print(f'PASS: {operations} OpenAPI operations; gateway denial matrix, real Auth/email, profile/catalogue/admin, NATS checks, moderation/search, notifications, JWT and private storage', flush=True)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        # No request bodies, tokens, credentials or raw service errors in test output.
        if isinstance(error, HTTPError):
            try:
                reason = ET.fromstring(error.read()).findtext('Code') or 'http_error'
            except ET.ParseError:
                reason = 'http_error'
            print(f'FAIL: local storage HTTP {error.code} {reason} {urlsplit(error.url).path}', file=sys.stderr)
        elif isinstance(error, AssertionError):
            print('FAIL: ' + str(error), file=sys.stderr)
        else:
            print('FAIL: local acceptance dependency or response error (' + type(error).__name__ + ')', file=sys.stderr)
        sys.exit(1)
