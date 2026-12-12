#!/usr/bin/env python3
"""Exercise the email flows through local Kong, GoTrue and Mailpit."""
import base64
import html
import json
import re
import secrets
import subprocess
import time
import uuid
from urllib.parse import parse_qs, urlsplit

import smoke

MAILPIT = 'http://127.0.0.1:8025'


def wait_for_mail(address, read):
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        inbox, _ = smoke.request('/api/v1/messages', base=MAILPIT)
        for message in inbox['messages']:
            if not any(recipient['Address'] == address for recipient in message['To']):
                continue
            detail, _ = smoke.request('/api/v1/message/' + message['ID'], base=MAILPIT)
            value = read(html.unescape(detail['HTML']))
            if value:
                return value
        time.sleep(0.3)
    raise AssertionError('Expected Auth email was not delivered to Mailpit')


def link(address, kind, previous=None):
    def read(body):
        for href in re.findall(r'href="([^"]+)"', body):
            params = parse_qs(urlsplit(href).query)
            match = params.get('token_hash', [None])[0]
            if params.get('type') == [kind] and match and match != previous:
                assert href.startswith(smoke.ENV['AUTH_CONFIRM_REDIRECT_URL'] + '?')
                return match
        return None
    return wait_for_mail(address, read)


def provider_signup(email, password):
    code = """
const [email,password]=process.argv.slice(1);
fetch(process.env.SUPABASE_URL+'/auth/v1/signup',{method:'POST',headers:{apikey:process.env.SUPABASE_ANON_KEY,'content-type':'application/json'},body:JSON.stringify({email,password})}).then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1));
"""
    subprocess.run(smoke.COMPOSE + ['exec', '-T', 'next-api', 'node', '-e', code, email, password], check=True, capture_output=True)


def student_account():
    """Email goes to the typed address, and both verified addresses of one student open one account."""
    def api(path, body, status=200):
        return smoke.request('/api/v1' + path, 'POST', body, None, status)[0]

    # The address pattern reads a suffix that starts with a letter and follows the two-digit year.
    school = 'q' + secrets.token_hex(4)
    name = 's' + secrets.token_hex(4)
    typed, student = f'{name}.bese24{school}@{school}.test', f'{name}.bese24{school}@student.nust.edu.pk'
    first, second, chosen = [secrets.token_hex(16) + tail for tail in ('A1', 'B2', 'C3')]
    smoke.sql(f"""
WITH campus AS (INSERT INTO public.campuses(code,name,city)
VALUES ('{school.upper()}','Synthetic student campus {school}','Test') RETURNING id),
school AS (INSERT INTO public.schools(campus_id,name,abbreviation)
SELECT id,'Synthetic student school','{school.upper()}' FROM campus RETURNING id),
programme AS (INSERT INTO public.programmes(school_id,name,duration_years) SELECT id,'Programme {school}',4 FROM school RETURNING id)
INSERT INTO public.allowed_email_domains(domain,school_id) SELECT '{school}.test',id FROM school;
INSERT INTO public.allowed_email_domains(domain) VALUES ('student.nust.edu.pk') ON CONFLICT DO NOTHING;
""")
    programme = smoke.sql(f"SELECT id FROM public.programmes WHERE name='Programme {school}';", True).strip()

    def profile(token, method='GET', body=None):
        return smoke.request('/api/v1/me/profile', method, body, token, 200)[0]

    # Someone else signs up with the student's address at the provider first. Their password must never
    # work once the student opens the link. The API itself accepts no password before that.
    planted = secrets.token_hex(16) + 'E5'
    provider_signup(typed, planted)
    api('/auth/register', {'email': typed, 'password': planted}, 422)
    time.sleep(1.1)
    created = api('/auth/register', {'email': typed}, 202)
    assert created == {'verification_required': True, 'email': typed}
    main = api('/auth/verify', {'type': 'signup', 'token_hash': link(typed, 'signup'), 'password': first})
    api('/auth/login', {'email': typed, 'password': planted}, 401)
    account = main['user']['id']
    profile(main['access_token'], 'PUT', {'display_name': 'Synthetic student', 'programme_id': programme,
        'admission_year': 2024, 'show_section': False, 'show_residence': False})
    # The other address has no sign-in yet: the password still works, and signing up mails that address.
    assert api('/auth/login', {'email': student, 'password': first})['user']['id'] == account
    assert api('/auth/register', {'email': student}, 202)['email'] == student
    used = link(student, 'signup')
    other = api('/auth/verify', {'type': 'signup', 'token_hash': used, 'password': second})
    assert other['user']['id'] == account
    assert profile(other['access_token'])['id'] == account
    refreshed = api('/auth/refresh', {'refresh_token': other['refresh_token']})
    assert refreshed['user']['id'] == account
    for address in (typed, student):
        for password in (first, second):
            assert api('/auth/login', {'email': address, 'password': password})['user']['id'] == account
    denied = smoke.request('/api/v1/auth/email-change', 'POST', {'email': f'new@{school}.test'}, refreshed['access_token'], 409)[0]
    assert denied['error']['code'] == 'main_address_required'
    # A repeat sign-up looks the same and mails a reset link to the typed address.
    assert api('/auth/register', {'email': typed}, 202) == created
    session = api('/auth/verify', {'type': 'recovery', 'token_hash': link(typed, 'recovery'), 'password': chosen})
    assert session['user']['id'] == account
    api('/auth/login', {'email': typed, 'password': first}, 401)
    # A reset asked from an address that has no sign-in, for example after Microsoft only, still arrives there.
    smoke.sql(f"DELETE FROM auth.users WHERE email='{student}';")
    api('/auth/password-reset', {'email': student}, 202)
    again = api('/auth/verify', {'type': 'signup', 'token_hash': link(student, 'signup', used), 'password': second})
    assert again['user']['id'] == account
    # A different student of the same school keeps a separate account.
    stranger = f'{name}x.bese24{school}@{school}.test'
    api('/auth/register', {'email': stranger}, 202)
    assert api('/auth/verify', {'type': 'signup', 'token_hash': link(stranger, 'signup'), 'password': first})['user']['id'] != account
    print('PASS: email goes to the typed address; both addresses of one student open one account', flush=True)


def run():
    def api(path, method='POST', body=None, token=None, status=200, error=None):
        data, headers = smoke.request('/api/v1' + path, method, body, token, status)
        assert headers['Cache-Control'] == 'no-store'
        if error:
            assert data['error']['code'] == error
        return data

    suffix = secrets.token_hex(5)
    school_a, school_b, programme = [str(uuid.uuid4()) for _ in range(3)]
    domain = f'auth-{suffix}.test'
    wrong_domain = f'other-{suffix}.test'
    address = f'original@{domain}'
    new_address = f'updated@{domain}'
    old_password = secrets.token_hex(16) + 'A1'
    reset_password = secrets.token_hex(16) + 'B2'
    final_password = secrets.token_hex(16) + 'C3'
    smoke.sql(f"""
WITH campus AS (INSERT INTO public.campuses(code,name,city)
VALUES ('AUTH{suffix.upper()}','Synthetic Auth campus {suffix}','Test') RETURNING id)
INSERT INTO public.schools(id,campus_id,name,abbreviation)
SELECT '{school_a}'::uuid,id,'Auth school A','A' FROM campus
UNION ALL SELECT '{school_b}'::uuid,id,'Auth school B','B' FROM campus;
INSERT INTO public.programmes(id,school_id,name,duration_years) VALUES ('{programme}','{school_a}','Auth programme',4);
INSERT INTO public.allowed_email_domains(domain,school_id) VALUES ('{domain}','{school_a}'),('{wrong_domain}','{school_b}');
""")
    api('/auth/register', body={'email': address}, status=202)
    original = link(address, 'signup')
    time.sleep(1.1)
    assert api('/auth/resend', body={'email': address}, status=202) == {'verification_required': True, 'email': address}
    resent = link(address, 'signup', original)
    api('/auth/verify', body={'type': 'signup', 'token_hash': original, 'password': old_password}, status=401)
    first = api('/auth/verify', body={'type': 'signup', 'token_hash': resent, 'password': old_password})
    other = api('/auth/login', body={'email': address, 'password': old_password})
    old_jwt = first['access_token']

    known = api('/auth/password-reset', body={'email': address}, status=202)
    unknown = api('/auth/password-reset', body={'email': f'missing@{domain}'}, status=202)
    assert known == {'accepted': True, 'email': address} and unknown == {'accepted': True, 'email': f'missing@{domain}'}
    recovery = {'type': 'recovery', 'token_hash': link(address, 'recovery'), 'password': reset_password}
    api('/auth/verify', body=dict(recovery, password='weak'), status=422)
    api('/auth/verify', body=dict(recovery, token_hash='invalid'), status=401)
    reset = api('/auth/verify', body=recovery)
    jwt = reset['access_token']
    api('/auth/verify', body=recovery, status=401)
    for session in (first, other):
        api('/auth/refresh', body={'refresh_token': session['refresh_token']}, status=401)
        api('/me/profile', 'GET', token=session['access_token'], status=401)
    api('/auth/login', body={'email': address, 'password': old_password}, status=401)
    api('/auth/login', body={'email': address, 'password': reset_password})
    api('/me/profile', 'PUT', {'display_name': 'Synthetic Auth student', 'programme_id': programme,
        'admission_year': 2026, 'show_section': False, 'show_residence': False}, jwt)

    api('/auth/email-change', body={'email': new_address}, status=401)
    api('/auth/email-change', body={'email': new_address}, token=old_jwt, status=401)
    api('/auth/email-change', body={'email': 'student@outside.test'}, token=jwt, status=422, error='email_domain_not_allowed')
    api('/auth/email-change', body={'email': f'student@{wrong_domain}'}, token=jwt, status=422, error='school_locked_to_email_domain')
    api('/auth/email-change', body={'email': new_address}, token=jwt, status=202)
    current = {'type': 'email_change', 'token_hash': link(address, 'email_change')}
    updated = {'type': 'email_change', 'token_hash': link(new_address, 'email_change')}
    assert api('/auth/verify', body=updated) == {'email_change_pending': True}
    repeated = api('/auth/verify', body=updated, status=(200, 401))
    assert repeated.get('email_change_pending') is True or repeated.get('error', {}).get('code') == 'unauthorized'
    assert api('/me/profile', 'GET', token=jwt)['email'] == address
    assert api('/auth/verify', body=current) == {'email_change_pending': False}
    api('/auth/verify', body=current, status=401)
    assert api('/me/profile', 'GET', token=jwt)['email'] == new_address
    api('/auth/login', body={'email': address, 'password': reset_password}, status=401)

    # Simulate an older sign-in without changing the signed access token or clock.
    payload = jwt.split('.')[1]
    claims = json.loads(base64.urlsafe_b64decode(payload + '=' * (-len(payload) % 4)))
    session_id = str(uuid.UUID(claims['session_id']))
    smoke.sql(f"UPDATE auth.sessions SET created_at=now()-interval '2 days' WHERE id='{session_id}';")
    api('/auth/password', 'PATCH', {'password': final_password}, jwt, 403, 'reauthentication_required')
    api('/auth/reauthenticate', token=jwt, status=202)
    def code(body):
        match = re.search(r'<strong>([0-9]{6,10})</strong>', body)
        return match.group(1) if match else None
    nonce = wait_for_mail(new_address, code)
    wrong_nonce = str((int(nonce) + 1) % 10**len(nonce)).zfill(len(nonce))
    api('/auth/password', 'PATCH', {'password': final_password, 'nonce': wrong_nonce}, jwt, 403, 'reauthentication_invalid')
    api('/auth/password', 'PATCH', {'password': final_password, 'nonce': nonce}, jwt, 204)
    api('/auth/login', body={'email': new_address, 'password': reset_password}, status=401)
    api('/auth/login', body={'email': new_address, 'password': final_password})
    print('PASS: signup resend, recovery and revocation, both inboxes, school and domain guards, and reauthentication via local Mailpit', flush=True)


if __name__ == '__main__':
    run()
    student_account()
