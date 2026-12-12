#!/usr/bin/env python3
"""Repeatable SRS flows against the local Kong stack. No hosted services or mocked workers."""
import argparse
import base64
from contextlib import ExitStack, contextmanager, nullcontext
import datetime
import hashlib
import hmac
import json
from pathlib import Path
import re
import secrets
import subprocess
import time
import traceback
from urllib.parse import urlencode, urlsplit
from urllib.request import Request
import uuid

import smoke
from auth_flows import run as auth_email_flows
from file_fixtures import documents, infected_archive, marked_png, pdf


class Flows:
    def __init__(self):
        self.spec, _ = smoke.request('/api/v1/openapi.json')
        self.seen = set()
        self.checks = 0
        self.started = time.monotonic()
        self.original = smoke.request
        smoke.request = self.request
        self.run = secrets.token_hex(5)
        self.reason = 'Synthetic SRS HTTP acceptance ' + self.run
        self.actor = None

    def request(self, path, method='GET', body=None, token=None, expected=200, headers=None, base=smoke.API):
        data, response_headers = self.original(path, method, body, token, expected, headers, base)
        self.checks += 1
        if base == smoke.API and (isinstance(expected, int) and expected < 300):
            for template, operations in self.spec['paths'].items():
                pattern = re.sub(r'\{[^}]+\}', '[^/]+', template)
                if re.fullmatch(pattern, urlsplit(path).path) and method.lower() in operations:
                    self.seen.add(operations[method.lower()]['operationId'])
        return data, response_headers

    def api(self, path, method='GET', body=None, token=None, status=200, code=None):
        data, headers = self.request('/api/v1' + path, method, body, token or self.actor, status)
        if code:
            assert data['error']['code'] == code, f'{method} {path}: wrong error code'
        if token or self.actor:
            assert headers.get('Cache-Control') == 'no-store', f'{path}: private response cacheable'
        return data

    def items(self, path, token=None):
        value = self.api(path, token=token)
        assert 'pagination' in value and isinstance(value['items'], list), path
        return value['items']

    def contains(self, path, identity, token=None, field='id'):
        assert any(row[field] == identity for row in self.items(path, token)), f'{path}: missing expected item'

    def account(self, label, programme):
        session = smoke.confirmed_account(label)
        token = session['access_token']
        self.api('/me/profile', token=token)
        self.api('/catalogue/campuses', token=token)
        self.api('/resources/drafts', 'POST', {}, token, 403, 'profile_incomplete')
        self.api('/me/profile', 'PUT', {'display_name': f'Synthetic {label} {self.run}', 'programme_id': programme,
                 'admission_year': 2026, 'section': 'A', 'residence': 'day_scholar',
                 'show_section': False, 'show_residence': False}, token)
        return session

    def create(self, kind, body):
        return self.api('/admin/' + kind, 'POST', {**body, 'reason': self.reason}, self.admin, 201)['id']

    def patch(self, kind, identity, body):
        return self.api(f'/admin/{kind}/{identity}', 'PATCH', {**body, 'reason': self.reason}, self.admin)

    @contextmanager
    def temporary_settings(self, changes):
        saved = {row['key']: row['value'] for row in self.api('/admin/settings', token=self.admin)['items']}
        with ExitStack() as restore:
            for key, value in changes.items():
                updated = self.patch('settings', key, {'value': value})
                restore.callback(self.patch, 'settings', key, {'value': saved[key]})
                assert updated['key'] == key and updated['value'] == value
            yield

    def draft(self, title=None, offering=None):
        return self.api('/resources/drafts', 'POST', {'title': title or 'Synthetic notes ' + self.run,
                        'offering_id': offering or self.offering, 'resource_type_id': self.rtype,
                        'tag_ids': [self.tag]}, status=201)['id']

    def revision(self, resource):
        return self.api(f'/resources/{resource}/revisions', 'POST', {'content_kind': 'link',
                        'link_url': 'https://example.test/no-network-fetch/' + self.run,
                        'confirm_sharing_rights': True}, status=201)['id']

    def wait_state(self, resource, state='pending_review', timeout=120):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            current = self.api(f'/resources/{resource}/manage')
            if current['status'] == state:
                return current
            assert current['status'] == 'processing', 'Unexpected worker result: ' + current['status']
            time.sleep(3 if state == 'check_failed' else 1)
        raise AssertionError('File check exceeded its bounded acceptance deadline')

    def submit(self, resource, revision, state='pending_review', timeout=120):
        body = {'revision_id': revision, 'idempotency_key': str(uuid.uuid4())}
        first = self.api(f'/resources/{resource}/submit', 'POST', body, status=202)
        replay = self.api(f'/resources/{resource}/submit', 'POST', body, status=202)
        assert first['submission_id'] == replay['submission_id'], 'Submission retry was not idempotent'
        return self.wait_state(resource, state, timeout)

    def review(self, resource, decision, token=None):
        return self.api(f'/moderation/resources/{resource}/review', 'POST',
                        {'decision': decision, 'reason': self.reason}, token or self.mod)

    def wait_mail(self, resource, subject):
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            messages, _ = self.request('/api/v1/messages', base='http://127.0.0.1:8025')
            for message in messages.get('messages', []):
                if message.get('Subject') != subject:
                    continue
                detail, _ = self.request('/api/v1/message/' + message['ID'], base='http://127.0.0.1:8025')
                if resource in detail.get('HTML', '') + detail.get('Text', ''):
                    assert self.reason in detail.get('HTML', '') + detail.get('Text', '')
                    return
            time.sleep(1)
        raise AssertionError('Decision email did not reach local Mailpit')

    def gateway_contracts(self):
        protected = 0
        for path, methods in self.spec['paths'].items():
            if path in ['/api/v1/readyz', '/api/v1/auth/hooks/before-user-created']:
                continue
            concrete = re.sub(r'\{[^}]+\}', smoke.CATALOGUE, path)
            for method, operation in methods.items():
                if method in ['get', 'post', 'put', 'patch', 'delete'] and operation.get('security'):
                    self.request(concrete, method.upper(), expected=401)
                    protected += 1
        self.request('/api/v1/auth/login', 'GET', expected=405)
        self.request('/prefix/api/v1/auth/login', 'POST', expected=404)
        for bucket in ['quarantine', 'resources']:
            self.request('/' + bucket + '/unknown', base='http://127.0.0.1:9000', expected=403)
        print(f'PASS SEC: {protected} gateway bearer denials and private storage', flush=True)

    def auth_and_catalogue(self):
        smoke.assert_stack_healthy()
        smoke.sql((smoke.ROOT / 'infra/tests/seed.sql').read_text())
        smoke.native_auth_checks()
        self.api('/healthz')
        self.api('/openapi.json')
        self.api('/docs')
        for private in ['/readyz', '/auth/hooks/before-user-created']:
            self.api(private, 'POST' if 'hooks' in private else 'GET', status=404)
        self.api('/auth/allowed-domains')
        oauth = self.api('/auth/oauth/azure/start', 'POST', {
            'redirect_origin': smoke.ENV['CORS_ALLOWED_ORIGINS'].split(',')[0], 'code_challenge': 'A' * 43,
        })
        assert 'provider=azure' in oauth['authorize_url'] and 'code_challenge_method=s256' in oauth['authorize_url']
        self.api('/auth/oauth/callback', 'POST', {'code': 'invalid-local-oauth-code', 'code_verifier': 'a' * 43},
                 status=401, code='oauth_code_invalid')
        self.api('/auth/register', 'POST', {'email': 'outside@outside.test', 'password': 'Password123'}, status=422, code='email_domain_not_allowed')
        self.api('/auth/resend', 'POST', {'email': 'outside@outside.test'}, status=202)
        admin = self.account('administrator', smoke.CATALOGUE)
        self.admin = admin['access_token']
        # The only privileged bootstrap. All later role/catalogue changes use HTTP and are audited.
        identity = str(uuid.UUID(admin['user']['id']))
        smoke.sql(f"BEGIN; INSERT INTO public.user_roles(user_id,role_code,granted_by) VALUES ('{identity}','administrator','{identity}'); INSERT INTO public.audit_log(actor_id,entity_type,entity_id,action,reason) VALUES ('{identity}','user','{identity}','local_bootstrap','Synthetic SRS HTTP bootstrap'); COMMIT;")
        self.campus = self.create('campuses', {'code': 'SRS-' + self.run.upper(), 'name': 'Synthetic campus ' + self.run, 'city': 'Synthetic city'})
        self.school = self.create('schools', {'campus_id': self.campus, 'name': 'Synthetic school ' + self.run, 'abbreviation': 'SRS'})
        self.programme = self.create('programmes', {'school_id': self.school, 'name': 'Synthetic programme ' + self.run, 'duration_years': 4})
        self.course = self.create('courses', {'school_id': self.school, 'code': 'SRS-330', 'title': 'Synthetic computing ' + self.run})
        self.instructor = self.create('instructors', {'name': 'Synthetic instructor ' + self.run, 'school_ids': [self.school]})
        self.rtype = self.create('resource-types', {'name': 'Synthetic notes ' + self.run})
        self.tag = self.create('tags', {'name': 'Synthetic tag ' + self.run})
        domain = self.create('domains', {'domain': self.run + '.example.test', 'school_id': self.school})
        # A unique term per run without relying on fixture SQL or an existing catalogue row.
        terms = self.items('/catalogue/terms?per_page=100', self.admin)
        year = next(y for y in range(7000, 9999) if not any(t['season'] == 'Fall' and t['year'] == y for t in terms))
        self.term = self.create('terms', {'season': 'Fall', 'year': year})
        self.offering = self.create('offerings', {'course_id': self.course, 'term_id': self.term, 'instructor_id': self.instructor})
        self.patch('terms', self.term, {'year': year})
        self.patch('offerings', self.offering, {'instructor_id': self.instructor})
        self.api(f'/admin/courses/{self.course}/programmes', 'POST', {'programme_id': self.programme, 'reason': self.reason}, self.admin, 204)
        alias = self.api(f'/admin/courses/{self.course}/aliases', 'POST', {'alias': 'Alias ' + self.run, 'reason': self.reason}, self.admin, 201)['id']
        self.alias = alias
        for kind, identity, body in [('campuses', self.campus, {'location': 'Synthetic location'}),
                                     ('schools', self.school, {'name': 'Synthetic reviewed school ' + self.run}),
                                     ('programmes', self.programme, {'duration_years': 5}),
                                     ('courses', self.course, {'title': 'Synthetic reviewed computing ' + self.run}),
                                     ('instructors', self.instructor, {'description': 'Synthetic instructor details'}),
                                     ('resource-types', self.rtype, {'description': 'Synthetic resource type'}),
                                     ('tags', self.tag, {'name': 'Reviewed tag ' + self.run}),
                                     ('domains', domain, {'is_active': False, 'clear_school': True})]:
            self.patch(kind, identity, body)
        self.api(f'/admin/instructors/{self.instructor}/schools/{self.school}', 'DELETE', {'reason': self.reason}, self.admin, 204)
        self.api(f'/admin/instructors/{self.instructor}/schools', 'POST', {'school_id': self.school, 'reason': self.reason}, self.admin, 204)
        self.contains('/admin/domains?per_page=100', domain, self.admin)
        student = self.account('student', self.programme)
        moderator = self.account('moderator', self.programme)
        other = self.account('other', smoke.CATALOGUE)
        self.actor = student['access_token']
        self.student_id = student['user']['id']
        self.mod = moderator['access_token']
        self.mod_id = moderator['user']['id']
        self.other = other['access_token']
        self.api(f'/admin/users/{self.mod_id}/roles', 'POST', {'role_code': 'moderator', 'reason': self.reason}, self.admin)
        self.api(f'/admin/users/{self.mod_id}/moderator-scopes', 'PUT', {'scopes': [{'programme_id': self.programme, 'admission_year': 2026}], 'reason': self.reason}, self.admin)
        self.api('/admin/stats', status=403, code='forbidden')
        refreshed = self.api('/auth/refresh', 'POST', {'refresh_token': student['refresh_token']})
        self.actor = refreshed['access_token']
        self.api('/me/profile')
        profile = self.api('/users/' + self.student_id, token=self.other)
        assert 'email' not in profile and 'section' not in profile and 'residence' not in profile
        for path, identity in [('campuses', self.campus), ('schools?campus_id=' + self.campus, self.school),
                               ('programmes?school_id=' + self.school, self.programme),
                               ('courses?q=srs%20330&programme_id=' + self.programme, self.course),
                               ('instructors?school_id=' + self.school, self.instructor),
                               ('terms?per_page=100', self.term), ('resource-types?per_page=100', self.rtype),
                               ('tags?q=' + self.run, self.tag), ('offerings?course_id=' + self.course, self.offering)]:
            self.contains('/catalogue/' + path, identity)
        course = self.api('/catalogue/courses/' + self.course)
        assert any(p['id'] == self.programme for p in course['programmes'])
        self.api('/catalogue/courses?include_inactive=true', status=403, code='forbidden')
        print('PASS AUTH/PROF/CAT: real signup, mail confirmation, login/refresh, onboarding, privacy, catalogue CRUD and scoped roles', flush=True)

    def support_and_requests(self):
        changed = self.api('/me/batch', 'POST', {'admission_year': 2025})
        assert changed['batch_self_changes'] == 1
        self.api('/me/batch', 'POST', {'admission_year': 2024}, status=409, code='batch_change_requires_approval')
        support = self.api('/me/support-requests', 'POST', {'category': 'batch_correction', 'requested_year': 2026, 'reason': self.reason}, status=201)
        self.contains('/me/support-requests', support['id'])
        self.contains('/admin/support-requests?status=pending', support['id'], self.admin)
        reviewed = self.api(f"/admin/support-requests/{support['id']}/review", 'POST', {'approve': True, 'reason': self.reason}, self.admin)
        assert reviewed['status'] == 'approved' and reviewed['review_reason'] == self.reason
        profile = self.api('/me/profile')
        assert profile['admission_year'] == 2026 and profile['batch_self_changes'] == 1
        self.api(f"/admin/support-requests/{support['id']}/review", 'POST', {'approve': True, 'reason': self.reason}, self.admin, 409, 'invalid_state')
        draft = self.draft()
        revision = self.revision(draft)
        for kind, resolved in [('course', self.course), ('instructor', self.instructor), ('term', self.term), ('resource_type', self.rtype)]:
            req = self.api('/catalogue/requests', 'POST', {'resource_id': draft, 'kind': kind, 'proposed_name': 'Synthetic missing ' + kind}, status=201)
            identity = req['id']
            self.api(f'/resources/{draft}/submit', 'POST', {'revision_id': revision, 'idempotency_key': str(uuid.uuid4())}, status=409, code='unresolved_catalogue_choice')
            self.contains('/catalogue/requests/queue', identity, self.mod)
            self.api(f'/catalogue/requests/{identity}/review', 'POST', {'decision': 'pending_admin', 'reason': self.reason}, self.admin, 403, 'forbidden')
            self.api(f'/catalogue/requests/{identity}/review', 'POST', {'decision': 'pending_admin', 'reason': self.reason}, self.mod)
            self.contains('/admin/support-requests', support['id'], self.admin)
            approved = self.api(f'/catalogue/requests/{identity}/review', 'POST', {'decision': 'approved', 'resolved_id': resolved, 'reason': self.reason}, self.admin)
            assert approved['status'] == 'approved' and approved['review_reason'] == self.reason
        self.contains('/me/catalogue-requests?resource_id=' + draft, identity)
        self.api(f'/resources/{draft}/draft', 'PATCH', {'description': self.reason})
        self.submit(draft, revision)
        self.review(draft, 'published')
        self.primary = draft
        rejected = self.api('/catalogue/requests', 'POST', {'kind': 'course', 'proposed_name': 'Synthetic declined course'}, status=201)
        self.api(f"/catalogue/requests/{rejected['id']}/review", 'POST', {'decision': 'rejected', 'reason': self.reason}, self.mod)
        print('PASS PROF/CAT/UPL/ADM: one batch correction, support approval, all four missing-option flows and reasoned catalogue decline', flush=True)

    def catalogue_sharing(self):
        path = f'/admin/courses/{self.course}/programmes'
        self.api(path, 'POST', {'programme_id': smoke.CATALOGUE, 'reason': self.reason}, self.admin, 204)
        other_id = self.api('/me/profile', token=self.other)['id']
        self.api(f'/admin/users/{other_id}/roles', 'POST', {'role_code': 'moderator', 'reason': self.reason}, self.admin)
        self.api(f'/admin/users/{other_id}/moderator-scopes', 'PUT', {'scopes': [{'programme_id': smoke.CATALOGUE, 'admission_year': 2026}], 'reason': self.reason}, self.admin)
        resource = self.draft('Explicit shared course ' + self.run)
        self.submit(resource, self.revision(resource))
        self.contains('/catalogue/courses?programme_id=' + smoke.CATALOGUE, self.course)
        self.api('/moderation/resources/' + resource, token=self.other)
        self.contains('/moderation/queue?course_id=' + self.course, resource, self.other, 'resource_id')
        self.api(path + '/' + smoke.CATALOGUE, 'DELETE', {'reason': self.reason}, self.admin, 204)
        self.api('/moderation/resources/' + resource, token=self.other, status=404, code='not_found')
        assert not self.items('/moderation/queue?course_id=' + self.course, self.other)
        self.api(f'/admin/users/{other_id}/roles/moderator', 'DELETE', {'reason': self.reason}, self.admin, 204)
        course = self.api('/catalogue/courses/' + self.course)
        assert course['school_id'] == self.school
        assert {p['id'] for p in course['programmes']} == {self.programme}
        audit = self.items('/admin/audit-logs?entity_id=' + self.course, self.admin)
        assert {'programme_linked', 'programme_unlinked'} <= {row['action'] for row in audit}
        self.review(resource, 'published')
        print('PASS CAT6/MOD: cross-school shared course, unchanged parents, immediate scope grant/revocation and audits', flush=True)

    def contributions_and_search(self):
        resource = self.primary
        self.api(f'/resources/{resource}/manage', token=self.other, status=404, code='not_found')
        self.api(f'/resources/{resource}/metadata', 'PATCH', {'title': 'Discoverable ' + self.run, 'description': self.reason, 'tag_ids': [self.tag]})
        self.wait_state(resource)
        self.review(resource, 'published')
        self.contains('/search?q=' + self.run, resource)
        filters = urlencode({'q': 'srs330', 'programme_id': self.programme, 'school_id': self.school, 'course_id': self.course,
                             'instructor_id': self.instructor, 'term_id': self.term, 'type_id': self.rtype})
        self.contains('/search?' + filters, resource)
        self.contains('/search?q=' + urlencode({'v': 'Alias ' + self.run})[2:], resource)
        self.items('/search?q=' + self.run + '&page=2&sort=newest')
        self.contains('/search?course_id=' + self.course + '&sort=helpful', resource)
        suggestions = self.api('/search/suggestions?' + urlencode({'q': 'Alias ' + self.run}))['items']
        assert any(row['id'] == self.course for row in suggestions)
        assert self.api('/search/suggestions?q=s')['items'] == []
        self.api('/search?q=impossibleresult' + self.run)
        self.api(f'/resources/{resource}')
        self.contains('/users/' + self.student_id + '/resources', resource, self.other)
        self.contains('/me/resources?status=published', resource)
        self.api(f'/resources/{resource}/bookmark', 'PUT')
        self.api(f'/resources/{resource}/bookmark', 'PUT')
        self.contains('/me/bookmarks', resource, field='resource_id')
        self.api(f'/resources/{resource}/bookmark', 'DELETE')
        assert not self.items('/me/bookmarks')
        vote = self.api(f'/resources/{resource}/helpful', 'PUT', token=self.other)
        assert vote['helpful_count'] == 1
        vote = self.api(f'/resources/{resource}/helpful', 'PUT', token=self.other)
        assert vote['helpful_count'] == 1
        self.api(f'/resources/{resource}/helpful', 'DELETE', token=self.other)
        assert self.api('/users/' + self.student_id, token=self.other)['helpful_vote_total'] == 0
        # A replacement keeps the published revision until submission, then hides it until reapproval.
        before = self.api('/me/upload-quota')['used_today']
        revision = self.revision(resource)
        self.api(f'/resources/{resource}')
        self.submit(resource, revision)
        self.api(f'/resources/{resource}', status=404, code='not_found')
        self.api(f'/moderation/resources/{resource}/review', 'POST', {'decision': 'changes_requested'}, self.mod, 422, 'validation_error')
        self.review(resource, 'changes_requested')
        self.wait_mail(resource, 'Resource changes requested')
        current = self.api(f'/resources/{resource}/manage')
        assert current['last_review_reason'] == self.reason
        self.api(f'/resources/{resource}/draft', 'PATCH', {'title': 'Corrected ' + self.run})
        revision = self.revision(resource)
        self.submit(resource, revision)
        # Granting moderator to an uploader must still never permit self-publication.
        self.api(f'/admin/users/{self.student_id}/roles', 'POST', {'role_code': 'moderator', 'reason': self.reason}, self.admin)
        self.api(f'/admin/users/{self.student_id}/moderator-scopes', 'PUT', {'scopes': [{'programme_id': self.programme, 'admission_year': 2026}], 'reason': self.reason}, self.admin)
        self.api(f'/moderation/resources/{resource}/review', 'POST', {'decision': 'published'}, status=403, code='forbidden')
        self.api(f'/admin/users/{self.student_id}/roles/moderator', 'DELETE', {'reason': self.reason}, self.admin, 204)
        self.contains('/moderation/queue?course_id=' + self.course, resource, self.mod, 'resource_id')
        self.api('/moderation/resources/' + resource, token=self.mod)
        self.review(resource, 'published')
        assert self.api('/me/upload-quota')['used_today'] == before
        history = self.items(f'/moderation/resources/{resource}/history', self.mod)
        assert any(h['action'] == 'changes_requested' and h['reason'] == self.reason for h in history)
        related = self.draft('Corrected ' + self.run)
        pending = self.submit(related, self.revision(related))
        assert any(f['candidate_resource_id'] == resource and f['similarity'] >= 0.6 for f in pending['duplicate_flags'])
        other_id = self.api('/me/profile', token=self.other)['id']
        self.api(f'/admin/users/{other_id}/roles', 'POST', {'role_code': 'moderator', 'reason': self.reason}, self.admin)
        self.api(f'/admin/users/{other_id}/moderator-scopes', 'PUT', {'scopes': [{'programme_id': smoke.CATALOGUE, 'admission_year': 2026}], 'reason': self.reason}, self.admin)
        self.api('/moderation/resources/' + related, token=self.other, status=404, code='not_found')
        assert not self.items('/moderation/queue?course_id=' + self.course, self.other)
        self.api(f'/admin/users/{other_id}/roles/moderator', 'DELETE', {'reason': self.reason}, self.admin, 204)
        # A local synthetic timestamp fixture tests the 72h boundary without waiting three days.
        identity = str(uuid.UUID(related))
        smoke.sql(f"UPDATE public.resources SET pending_since=now()-interval '73 hours' WHERE id='{identity}' AND status='pending_review';")
        self.api('/moderation/resources/' + related, token=self.mod, status=403, code='forbidden')
        self.contains('/admin/moderation/escalated?course_id=' + self.course, related, self.admin, 'resource_id')
        self.review(related, 'rejected', self.admin)
        self.wait_mail(related, 'Resource rejected')
        # Retry rejected material with a new revision.
        self.submit(related, self.revision(related))
        self.review(related, 'published')
        self.contains(f'/resources/{resource}/related', related)
        self.review(related, 'archived')
        self.api(f'/resources/{related}', status=404, code='not_found')
        self.api(f'/admin/resources/{related}', 'DELETE', {'reason': self.reason}, self.admin, 204)
        print('PASS UPL/MOD/SRCH/RES: metadata refresh, combined/alias search, interactions, replacement, changes/rejection retries, no self-approval, archive and removal', flush=True)

    def notifications_and_reports(self):
        self.api('/me/notification-preferences')
        self.api('/me/notification-preferences', 'PUT', {'email_enabled': False})
        assert self.api('/me/notification-preferences')['email_enabled'] is False
        self.api('/me/notification-preferences', 'PUT', {'email_enabled': True})
        self.api(f'/courses/{self.course}/follow', 'PUT', token=self.other)
        self.contains('/me/course-follows', self.course, self.other, 'course_id')
        resource = self.draft('Followed new publication ' + self.run)
        self.submit(resource, self.revision(resource))
        self.review(resource, 'published')
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            inbox = self.items('/me/notifications?per_page=100', self.other)
            matching = [n for n in inbox if n.get('resource_id') == resource]
            if matching:
                break
            time.sleep(1)
        else:
            raise AssertionError('Course follower notification did not arrive')
        identity = matching[0]['id']
        self.api(f'/me/notifications/{identity}/read', 'POST', status=404, code='not_found')
        self.api(f'/me/notifications/{identity}/read', 'POST', token=self.other)
        self.api('/me/notifications/read-all', 'POST', token=self.other)
        assert self.api('/me/notifications/unread-count', token=self.other)['unread_count'] == 0
        self.api(f'/courses/{self.course}/follow', 'DELETE', token=self.other)
        # Existing fresh accounts supply three distinct verified reporters without extra bootstrap SQL.
        self.api(f'/resources/{resource}/reports', 'POST', {'category': 'wrong_course'}, self.other, 201)
        self.api(f'/resources/{resource}/reports', 'POST', {'category': 'wrong_course'}, self.other, 409, 'duplicate_report')
        self.api(f'/resources/{resource}/reports', 'POST', {'category': 'duplicate'}, self.admin, 201)
        result = self.api(f'/resources/{resource}/reports', 'POST', {'category': 'broken_file_or_link'}, self.mod, 201)
        assert result['auto_hidden'] is True
        self.api(f'/resources/{resource}', status=404, code='not_found')
        assert not self.items('/search?course_id=' + self.course + '&q=Followed')
        self.contains('/admin/resources/hidden?per_page=100', resource, self.admin)
        self.api(f'/moderation/resources/{resource}/review', 'POST', {'decision': 'published'}, self.mod, 403, 'forbidden')
        self.review(resource, 'published', self.admin)
        self.review(resource, 'hidden')
        self.api(f'/admin/resources/{resource}', 'DELETE', {'reason': self.reason}, self.admin, 204)
        # An appeal remains possible immediately after suspension, while normal operations are denied.
        identity = self.student_id
        self.api(f'/admin/users/{identity}/suspend', 'POST', {'reason': self.reason}, self.admin)
        self.api('/search?q=Synthetic', status=403, code='account_suspended')
        appeal = self.api('/me/support-requests', 'POST', {'category': 'account_issue', 'reason': self.reason}, status=201)
        self.contains('/me/support-requests', appeal['id'])
        self.api(f'/admin/users/{identity}/unsuspend', 'POST', {'reason': self.reason}, self.admin)
        self.api('/search?q=Synthetic')
        self.api(f"/admin/support-requests/{appeal['id']}/review", 'POST', {'approve': False, 'reason': self.reason}, self.admin)
        self.contains('/admin/users?q=' + self.run, identity, self.admin)
        self.items('/admin/moderation/escalated', self.admin)
        self.items('/admin/no-result-queries', self.admin)
        audit = self.items('/admin/audit-logs?entity_id=' + identity + '&per_page=100', self.admin)
        assert {'suspended', 'unsuspended'} <= {row['action'] for row in audit}
        self.api('/admin/stats', token=self.admin)
        print('PASS NOTF/MOD/ADM: follower inbox ownership/read state, preferences, duplicate reports/auto-hide, admin restoration, suspension/appeal and audits', flush=True)

    def stage_upload(self, title, payloads, url_seconds=None):
        resource = self.draft(title)
        revision = self.api(f'/resources/{resource}/revisions', 'POST', {'content_kind': 'files', 'confirm_sharing_rights': True}, status=201)['id']
        uploads = []
        for slot, (name, payload) in enumerate(payloads, 1):
            upload = self.api(f'/resources/{resource}/revisions/{revision}/upload-urls', 'POST',
                              {'slot': slot, 'original_name': name, 'byte_size': len(payload)}, status=201)
            url = urlsplit(upload['upload']['url'])
            assert url.scheme == 'http' and url.hostname == '127.0.0.1' and url.port == 9000
            if url_seconds is not None:
                assert 0 < self.upload_expiry(upload) - time.time() <= url_seconds, 'API did not adopt the live upload lifetime'
            with smoke.HTTP.open(Request(upload['upload']['url'], data=payload, method='PUT', headers=upload['upload']['headers']), timeout=15) as response:
                assert response.status == 200
            uploads.append((upload, payload, name))
        return resource, revision, uploads

    @staticmethod
    def upload_expiry(upload):
        return datetime.datetime.fromisoformat(upload['expires_at'].replace('Z', '+00:00')).timestamp()

    def finalize_upload(self, resource, revision, uploads):
        for upload, _, _ in uploads:
            assert time.time() > self.upload_expiry(upload) + 1
            path = f"/resources/{resource}/revisions/{revision}/files/{upload['file_id']}/complete"
            self.api(path, 'POST', {'session_id': upload['session_id']})
            self.api(path, 'POST', {'session_id': upload['session_id']})

    def stage_files(self, url_seconds=None):
        self.file_cases = []
        files = documents(self.run)
        cases = [('documents', files[:5], 'pending_review'), ('archive', files[5:], 'pending_review'),
                 ('spoofed', [('spoofed.pdf', b'MZ unsupported executable ' + self.run.encode())], 'rejected'),
                 ('infected', [('infected.zip', infected_archive(self.run))], 'rejected'),
                 ('duplicate', [files[0]], 'rejected'),
                 ('outage', [('outage.pdf', pdf(self.run + 'outage', pages=1))], 'check_failed')]
        for label, payloads, state in cases:
            resource, revision, uploads = self.stage_upload('File case ' + label + ' ' + self.run, payloads, url_seconds)
            if label == 'documents':
                self.api(f'/resources/{resource}/revisions/{revision}/upload-urls', 'POST',
                         {'slot': 6, 'original_name': 'sixth.pdf', 'byte_size': 42}, status=422, code='validation_error')
                self.api(f'/resources/{resource}/revisions/{revision}/upload-urls', 'POST',
                         {'slot': 1, 'original_name': 'large.pdf', 'byte_size': 26214401}, status=422, code='validation_error')
                self.api(f'/resources/{resource}/revisions/{revision}/upload-urls', 'POST',
                         {'slot': 1, 'original_name': 'unsafe.exe', 'byte_size': 42}, status=422, code='validation_error')
            self.file_cases.append((label, resource, revision, uploads, state))
        print('Staged real PDF/DOCX/PPTX/XLSX/JPG/ZIP, spoofed type, EICAR and duplicate uploads; awaiting signed PUT expiry', flush=True)

    def finish_files(self):
        for label, resource, revision, uploads, state in self.file_cases:
            # The PNG workflow waited for a later URL, so these URLs must have expired too.
            self.finalize_upload(resource, revision, uploads)
            if label == 'outage':
                self.check_failure_recovery(resource, revision)
                continue
            current = self.submit(resource, revision, state)
            checked = current['current_revision']['files']
            if state == 'pending_review':
                for file, (upload, payload, name) in zip(checked, uploads):
                    assert file['sha256'] == hashlib.sha256(payload).hexdigest()
                    assert file['storage_state'] == 'clean' and file['antivirus_result'] == 'clean'
                    if name.endswith(('.pdf', '.docx', '.pptx')):
                        assert file['extracted_pages'] == 50, 'Document extraction exceeded or missed the 50-page boundary'
                self.review(resource, 'published')
                if label == 'documents':
                    self.original_file = checked[0]['id']
                    self.contains('/search?format=pdf&q=' + self.run + '&course_id=' + self.course, resource)
                    for name in ['pdf', 'docx', 'pptx', 'xlsx', 'jpg']:
                        self.contains('/search?format=' + name + '&course_id=' + self.course, resource)
                    self.contains('/search?q=page50&course_id=' + self.course, resource)
                    identity = str(uuid.UUID(revision))
                    bounded = smoke.sql(f"SELECT count(*) FROM public.resource_files WHERE revision_id='{identity}' AND detected_format IN ('pdf','docx','pptx') AND extracted_text LIKE '%page50%' AND extracted_text NOT LIKE '%page51%';", scalar=True)
                    assert bounded.strip() == '3', 'Extractor included text beyond the first 50 pages'
            else:
                assert all(file['storage_state'] == 'deleted' and file['check_status'] == 'failed' for file in checked)
                if label == 'infected':
                    assert checked[0]['antivirus_result'] == 'infected'
                if label == 'duplicate':
                    assert checked[0]['duplicate_of_file_id'] == self.original_file
                self.api(f'/resources/{resource}', status=404, code='not_found')
                self.assert_rejected_bytes_removed(resource, revision, uploads)
            print('PASS CHK file case: ' + label, flush=True)

    def check_content(self):
        image = (Path(__file__).with_name('fixtures') / 'synthetic-figure.png').read_bytes()
        url_seconds = 15
        text_threshold = 0.80
        image_threshold = 0.20
        rejection_subject = 'Synthetic content review ' + self.run
        policy = {'uploads.url_seconds': url_seconds, 'checks.extract_pages': 2,
                  'content_checks.text_threshold': text_threshold, 'content_checks.image_threshold': image_threshold,
                  'notifications.rejected_subject': rejection_subject}
        self.api('/admin/settings', status=403, code='forbidden')
        self.api('/admin/settings/content_checks.text_threshold', 'PATCH',
                 {'value': text_threshold, 'reason': self.reason}, status=403, code='forbidden')
        self.content_results = []
        with self.temporary_settings(policy):
            clean = self.stage_upload('Calculus lecture notes ' + self.run,
                                      [('calculus.pdf', pdf('Differential equations ' + self.run, pages=3))], url_seconds)
            toxic = self.stage_upload('Algebra study guide ' + self.run,
                                      [('algebra.pdf', pdf('You are a stupid idiot. ' + self.run, pages=1))], url_seconds)
            visual = self.stage_upload('Image review sample ' + self.run,
                                       [('figure.png', marked_png(image, self.run))], url_seconds)
            expiry = max(self.upload_expiry(upload) for _, _, uploads in (clean, toxic, visual)
                         for upload, _, _ in uploads)
            time.sleep(max(0, expiry + 1.5 - time.time()))

            for case, score_source, decision in ((clean, None, 'published'), (toxic, 'text_score', 'published'),
                                                  (visual, 'image_score', 'rejected')):
                resource, revision, _ = case
                self.finalize_upload(*case)
                result = self.submit(resource, revision)
                file = result['current_revision']['files'][0]
                assert file['check_status'] == 'passed' and file['storage_state'] == 'clean'
                if score_source is None:
                    assert file['extracted_pages'] == 2, 'Scanner did not adopt the live extraction limit'

                queue = self.items('/moderation/queue?course_id=' + self.course, self.mod)
                scores = next((row.get('content_check') for row in queue if row['resource_id'] == resource), None)
                assert scores is not None, 'Scoped queue is missing content scores'
                detail = self.api('/moderation/resources/' + resource, token=self.mod)
                assert detail['content_check'] == scores and scores['provider'] == 'local'
                assert scores['text_threshold'] == text_threshold and scores['image_threshold'] == image_threshold
                assert 0 <= scores['text_score'] <= 1 and 0 <= scores['image_score'] <= 1
                assert (scores['text_score'] >= text_threshold) == (score_source == 'text_score')
                assert (scores['image_score'] >= image_threshold) == (score_source == 'image_score')
                assert scores['flagged'] is (score_source is not None)
                if score_source:
                    assert scores['action'] == 'hold'
                    self.api(f'/moderation/resources/{resource}/review', 'POST',
                             {'decision': 'changes_requested', 'reason': self.reason}, self.mod, 409, 'invalid_state')
                else:
                    assert 'action' not in scores

                self.api(f'/resources/{resource}', token=self.other, status=404, code='not_found')
                self.api(f"/resources/{resource}/files/{file['id']}/download-url", 'POST', {},
                         self.other, 404, 'not_found')
                assert not any(row['id'] == resource for row in self.items('/search?course_id=' + self.course, self.other))
                self.review(resource, decision)
                history = self.items(f'/moderation/resources/{resource}/history', self.mod)
                assert any(row['action'] == decision and row['reason'] == self.reason for row in history)
                if decision == 'published':
                    self.api(f'/resources/{resource}', token=self.other)
                    self.contains('/search?course_id=' + self.course, resource, self.other)
                else:
                    assert self.api(f'/resources/{resource}/manage')['status'] == 'rejected'
                    self.api(f'/resources/{resource}', token=self.other, status=404, code='not_found')
                    assert not any(row['id'] == resource for row in self.items('/search?course_id=' + self.course, self.other))
                    self.wait_mail(resource, rejection_subject)
                self.content_results.append({'flagged_by': score_source, 'decision': decision,
                                             'text_score': round(scores['text_score'], 4),
                                             'image_score': round(scores['image_score'], 4)})
            admin_id = self.api('/me/profile', token=self.admin)['id']
            audit = self.items(f'/admin/audit-logs?actor_id={admin_id}&entity_type=app_setting&action=setting_updated', self.admin)
            for key in ('checks.extract_pages', 'content_checks.text_threshold', 'content_checks.image_threshold',
                        'notifications.rejected_subject'):
                assert any(row['reason'] == self.reason and row['details']['setting_key'] == key
                           and row['details']['value'] == policy[key] for row in audit)
        print('PASS live settings and content review: API expiry, scanner extraction, scores, privacy, approval and rejection email', flush=True)

    def check_failure_recovery(self, resource, revision):
        # No other file cases are outstanding. Preserve the daemon volume and restore even on failure.
        try:
            subprocess.run(smoke.COMPOSE + ['stop', 'clamav'], check=True, capture_output=True, timeout=40)
            print('Testing real scanner outage through the initial attempt and three durable retries', flush=True)
            failed = self.submit(resource, revision, 'check_failed', timeout=330)
            assert failed['title'] == 'File case outage ' + self.run
            assert failed['current_revision']['check_job_state'] == 'failed'
            identity = str(uuid.UUID(revision))
            attempts = smoke.sql(f"SELECT attempts FROM public.file_check_jobs WHERE revision_id='{identity}' AND state='failed';", scalar=True)
            assert attempts.strip() == '4', 'Check failure did not exhaust exactly four attempts'
        finally:
            subprocess.run(smoke.COMPOSE + ['start', 'clamav'], check=True, capture_output=True, timeout=40)
        smoke.assert_stack_healthy()
        self.api(f'/resources/{resource}', status=404, code='not_found')
        before = self.api('/me/upload-quota')['used_today']
        self.submit(resource, self.revision(resource))
        self.review(resource, 'published')
        assert self.api('/me/upload-quota')['used_today'] == before
        print('PASS CHK6: four real failed attempts, preserved metadata and successful new-revision recovery', flush=True)

    def assert_rejected_bytes_removed(self, resource, revision, uploads):
        keys = []
        for upload, _, _ in uploads:
            file = upload['file_id']
            keys.extend([['quarantine', f'{resource}/{file}'], ['quarantine', f'{resource}/{revision}/{file}'],
                         ['clean', f'{resource}/{revision}/{file}']])
        script = r"""
const {Client}=require('minio');
const endpoint=new URL('http://'+process.env.STORAGE_ENDPOINT);
const client=new Client({endPoint:endpoint.hostname,port:Number(endpoint.port),useSSL:false,
 accessKey:process.env.STORAGE_ACCESS_KEY,secretKey:process.env.STORAGE_SECRET_KEY,region:process.env.STORAGE_REGION});
(async()=>{for(const[kind,key]of JSON.parse(process.argv[1])){
 const bucket=process.env[kind==='clean'?'STORAGE_CLEAN_BUCKET':'STORAGE_QUARANTINE_BUCKET'];
 try{await client.statObject(bucket,key)}catch(e){if(['NoSuchKey','NotFound'].includes(e.code))continue;throw e}
 throw new Error('Rejected object still exists');
}})().catch(()=>{process.exitCode=1});
"""
        result = subprocess.run(smoke.COMPOSE + ['exec', '-T', 'next-api', 'node', '-e', script, json.dumps(keys)],
                                capture_output=True, timeout=25)
        assert result.returncode == 0, 'Rejected file retained source or checked bytes in object storage'

    def quota_and_token_boundaries(self):
        quota = self.api('/me/upload-quota')
        assert quota['daily_limit'] == 15 and quota['timezone'] == 'Asia/Karachi'
        for number in range(quota['remaining_today']):
            resource = self.draft(f'Quota acceptance {number} {self.run}')
            self.submit(resource, self.revision(resource))
        assert self.api('/me/upload-quota')['remaining_today'] == 0
        overflow = self.draft('Quota overflow ' + self.run)
        revision = self.revision(overflow)
        self.api(f'/resources/{overflow}/submit', 'POST', {'idempotency_key': str(uuid.uuid4()), 'revision_id': revision},
                 status=429, code='upload_quota_exceeded')
        assert self.api(f'/resources/{overflow}/manage')['status'] == 'draft'
        assert self.api('/me/upload-quota')['used_today'] == 15
        self.api(f'/resources/{overflow}/draft', 'DELETE', status=204)
        self.api('/me/profile', token=self.actor[:-8] + 'invalidx', status=401)
        encode = lambda value: base64.urlsafe_b64encode(value).rstrip(b'=')
        claims = {'iss': smoke.ENV['SUPABASE_JWT_ISSUER'], 'aud': 'authenticated', 'sub': self.student_id,
                  'iat': int(time.time()) - 100, 'exp': int(time.time()) - 1}
        unsigned = encode(b'{"alg":"HS256","typ":"JWT"}') + b'.' + encode(json.dumps(claims).encode())
        expired = unsigned + b'.' + encode(hmac.new(smoke.ENV['SUPABASE_JWT_SECRET'].encode(), unsigned, hashlib.sha256).digest())
        self.api('/me/profile', token=expired.decode(), status=401)
        self.request('/api/v1/me/profile?jwt=' + self.actor, expected=401)
        print('PASS UPL/SEC: real 15/day quota rollback, tampered/expired/query-string JWT denial', flush=True)

    def email_opt_out_and_digest(self):
        # Replacement stays available at the new-resource quota, and opt-out affects email only.
        resource = self.primary
        revision = self.revision(resource)
        self.submit(resource, revision)
        self.api('/me/notification-preferences', 'PUT', {'email_enabled': False})
        self.review(resource, 'changes_requested')
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            notices = self.items('/me/notifications?per_page=100')
            if any(n.get('resource_id') == resource and n['kind'] == 'resource_changes_requested' for n in notices):
                identity = str(uuid.UUID(revision))
                delivered = smoke.sql(f"SELECT count(*) FROM public.notifications n JOIN public.event_outbox e ON e.id=n.event_id WHERE e.payload->>'revision_id'='{identity}' AND n.kind='resource_changes_requested';", scalar=True)
                if delivered.strip() == '1':
                    break
            time.sleep(1)
        else:
            raise AssertionError('Opt-out incorrectly suppressed the in-app notification')
        time.sleep(2)
        emails = smoke.sql(f"SELECT count(*) FROM public.email_deliveries d JOIN public.event_outbox e ON e.id=d.event_id WHERE e.payload->>'revision_id'='{identity}' AND d.kind='changes_requested';", scalar=True)
        assert emails.strip() == '0', 'Email opt-out was ignored'
        self.api('/me/notification-preferences', 'PUT', {'email_enabled': True})
        self.submit(resource, self.revision(resource))
        self.review(resource, 'published')
        # Make the running scheduler due through the same audited API used by administrators.
        mod_email = self.api('/me/profile', token=self.mod)['email']
        with self.temporary_settings({'notifications.digest_hour': 0, 'notifications.digest_minute': 0}):
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                messages, _ = self.request('/api/v1/messages', base='http://127.0.0.1:8025')
                if any(m.get('Subject') == 'NustVerse moderator summary' and any(t.get('Address') == mod_email for t in m.get('To', [])) for m in messages.get('messages', [])):
                    break
                time.sleep(1)
            else:
                raise AssertionError('Daily moderator summary did not reach Mailpit')
            time.sleep(2)
            mod_id = str(uuid.UUID(self.mod_id))
            count = smoke.sql(f"SELECT count(*) FROM public.email_deliveries WHERE user_id='{mod_id}' AND kind='moderator_digest' AND sent_at IS NOT NULL;", scalar=True)
            assert count.strip() == '1', 'Daily summary was not idempotent'
        print('PASS NOTF: email opt-out preserves inbox and one real daily moderator summary reached Mailpit', flush=True)

    def finish(self):
        # Exercise reversible catalogue relationship removal and offering merge with a real draft.
        source = self.create('offerings', {'course_id': self.course})
        draft = self.draft('Offering merge ' + self.run, source)
        merged = self.api('/admin/offerings/merge', 'POST', {'source_offering_id': source, 'target_offering_id': self.offering, 'reason': self.reason}, self.admin)
        assert merged['reassigned_resources'] == 1
        assert self.api(f'/resources/{draft}/manage')['offering_id'] == self.offering
        self.api(f'/resources/{draft}/draft', 'DELETE', status=204)
        self.api(f'/admin/courses/{self.course}/aliases/{self.alias}', 'DELETE', {'reason': self.reason}, self.admin, 204)
        self.api(f'/admin/courses/{self.course}/programmes/{self.programme}', 'DELETE', {'reason': self.reason}, self.admin, 204)
        self.api(f'/admin/courses/{self.course}/programmes', 'POST', {'programme_id': self.programme, 'reason': self.reason}, self.admin, 204)
        self.api('/auth/logout', 'POST', token=self.other, status=204)
        smoke.assert_stack_healthy()
        public = {operation['operationId'] for path, methods in self.spec['paths'].items() for method, operation in methods.items()
                  if method in ['get', 'post', 'put', 'patch', 'delete'] and path not in ['/api/v1/readyz', '/api/v1/auth/hooks/before-user-created']}
        missing = sorted(public - self.seen)
        assert not missing, 'Untested public operations: ' + ', '.join(missing)
        result = {'public_operations': len(self.seen), 'private_operations_blocked': 2,
                  'http_checks': self.checks, 'elapsed_seconds': round(time.monotonic() - self.started, 1),
                  'missing_operations': missing, 'content_checks': self.content_results, 'result': 'passed'}
        print(json.dumps(result, sort_keys=True), flush=True)
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path, help='Write sanitized aggregate JSON results')
    parser.add_argument('--catalogue-sharing-only', action='store_true', help='Run the bounded shared-course regression without file/outage cases')
    parser.add_argument('--short-upload-ttl', action='store_true', help='Set a 15-second PUT lifetime through the admin API and restore it after the file cases')
    args = parser.parse_args()
    flows = Flows()
    if args.catalogue_sharing_only:
        flows.auth_and_catalogue()
        flows.catalogue_sharing()
        smoke.assert_stack_healthy()
        result = {'scope': 'catalogue-sharing', 'result': 'passed', 'http_checks': flows.checks}
        if args.report:
            args.report.write_text(json.dumps(result, indent=2) + '\n')
        return
    flows.gateway_contracts()
    flows.auth_and_catalogue()
    with flows.temporary_settings({'rate.auth': 60}):
        auth_email_flows()
    flows.catalogue_sharing()
    flows.support_and_requests()
    flows.contributions_and_search()
    flows.notifications_and_reports()
    url_seconds = 15 if args.short_upload_ttl else None
    stage_settings = flows.temporary_settings({'uploads.url_seconds': url_seconds}) if url_seconds else nullcontext()
    with stage_settings:
        flows.stage_files(url_seconds)
        smoke.file_workflow(flows.actor, flows.admin)
    flows.finish_files()
    flows.check_content()
    flows.quota_and_token_boundaries()
    flows.email_opt_out_and_digest()
    result = flows.finish()
    if args.report:
        args.report.write_text(json.dumps(result, indent=2) + '\n')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        # Never print provider bodies, credentials, signed URLs or tokens.
        frame = traceback.extract_tb(error.__traceback__)[-1]
        reason = str(error) if isinstance(error, AssertionError) and str(error) else type(error).__name__
        print(f'FAIL {Path(frame.filename).name}:{frame.lineno}: {reason}', flush=True)
        raise SystemExit(1)
