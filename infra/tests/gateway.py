#!/usr/bin/env python3
"""Local Kong rate, trust, CORS, Redis fail-closed and persistence acceptance."""
import concurrent.futures
import json
import subprocess
import sys
import time
from urllib.error import HTTPError
from urllib.request import Request
from smoke import API, COMPOSE, ENV, HTTP, private_ready


def edge(path, method='GET', headers=None, body=None):
    hdr = dict(headers or {})
    if body is not None:
        hdr['Content-Type'] = 'application/json'
    try:
        response = HTTP.open(Request(API + path, data=json.dumps(body).encode() if body is not None else None, method=method, headers=hdr), timeout=10)
    except HTTPError as error:
        response = error
    response.read()
    return response.code, response.headers


def compose(*args):
    subprocess.run(COMPOSE + list(args), check=True, capture_output=True, timeout=40)


def main():
    assert edge('/api/v1/healthz')[0] == 200
    origin = ENV['CORS_ALLOWED_ORIGINS'].split(',')[0]
    status, headers = edge('/api/v1/resources/drafts', 'OPTIONS', {'Origin': origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type'})
    assert status == 200 and headers.get('Access-Control-Allow-Origin') == origin
    _, bad = edge('/api/v1/resources/drafts', 'OPTIONS', {'Origin': 'https://outside.test', 'Access-Control-Request-Method': 'POST'})
    assert bad.get('Access-Control-Allow-Origin') != 'https://outside.test'
    for path in ['/api/v1/readyz', '/api/v1/readyz/', '/api/v1/auth/hooks/before-user-created', '/api/v1/auth/hooks/before-user-created/']:
        for method in ['GET', 'POST', 'OPTIONS', 'DELETE']:
            assert edge(path, method)[0] == 404
    assert edge('/prefix/api/v1/auth/login', 'POST', body={})[0] == 404
    assert edge('/api/v1/auth/login', 'GET')[0] == 405
    assert edge('/api/v1/me/profile')[0] == 401
    for _ in range(12):
        assert edge('/api/v1/auth/allowed-domains')[0] == 200, 'Domain hints incorrectly share the Auth mutation bucket'
    # Exhaust any existing window, then wait for both gateway and Next counters to reset.
    for _ in range(12):
        status, headers = edge('/api/v1/auth/register', 'POST', body={})
        if status == 429:
            wait = 60  # Kong's fixed minute and Next's rolling TTL must both expire.
            print(f'Waiting {wait}s for a clean real rate-limit window', flush=True)
            time.sleep(wait)
            break
        assert status == 422
    else:
        raise AssertionError('Auth limit did not close')
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        statuses = list(pool.map(lambda _: edge('/api/v1/auth/register', 'POST', body={})[0], range(10)))
    assert statuses == [422] * 10, 'Fresh Auth window must admit exactly ten validated requests'
    status, headers = edge('/api/v1/auth/register', 'POST', {'X-Forwarded-For': '198.51.100.2', 'X-Real-IP': '198.51.100.3', 'X-Nustverse-Proxy-Secret': 'forged'}, {})
    assert status == 429 and int(headers.get('Retry-After', '0')) > 0, 'Forwarded headers bypassed the limit'
    print('PASS: concurrent Auth10/IP, domain hints120, forwarded-IP protection, exact CORS and private routes', flush=True)
    try:
        compose('stop', 'redis')
        assert edge('/api/v1/auth/allowed-domains')[0] == 503, 'Redis outage must fail closed as503'
        assert edge('/api/v1/healthz')[0] == 200, 'Process liveness must remain independent'
    finally:
        compose('start', 'redis')
    for _ in range(30):
        try:
            private_ready()
            break
        except subprocess.CalledProcessError:
            time.sleep(1)
    else:
        raise AssertionError('API readiness did not recover after Redis restart')
    assert edge('/api/v1/auth/register', 'POST', body={})[0] == 429, 'Restart lost security counters'
    print('PASS: Redis outage503, independent liveness, recovered readiness and persisted counters', flush=True)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('FAIL: ' + (str(error) if isinstance(error, AssertionError) else type(error).__name__), file=sys.stderr)
        sys.exit(1)
