#!/usr/bin/env python3
"""Synthetic local-only Auth/Kong acceptance for domain-bound school transfers."""
import json
import secrets
import uuid

from smoke import request, sql, confirmed_account


def uid():
    return str(uuid.uuid4())


def main():
    campus_a, campus_b = uid(), uid()
    school_a, school_b, school_c = uid(), uid(), uid()
    programme_a, programme_b, programme_c = uid(), uid(), uid()
    suffix = secrets.token_hex(4)
    domain, free_domain = f'lock-{suffix}.test', f'free-{suffix}.test'
    sql(f"""
INSERT INTO public.campuses(id,code,name,city) VALUES
 ('{campus_a}','LOCKA{suffix.upper()}','Synthetic lock campus A','Test'),
 ('{campus_b}','LOCKB{suffix.upper()}','Synthetic lock campus B','Test');
INSERT INTO public.schools(id,campus_id,name,abbreviation) VALUES
 ('{school_a}','{campus_a}','Synthetic lock school A','A'),
 ('{school_b}','{campus_b}','Synthetic lock school B','B'),
 ('{school_c}','{campus_b}','Synthetic lock school C','C');
INSERT INTO public.programmes(id,school_id,name,duration_years) VALUES
 ('{programme_a}','{school_a}','Synthetic lock programme A',4),
 ('{programme_b}','{school_b}','Synthetic lock programme B',4),
 ('{programme_c}','{school_c}','Synthetic lock programme C',4);
INSERT INTO public.allowed_email_domains(domain,school_id) VALUES
 ('{domain}','{school_a}'),('{free_domain}',NULL);
""")
    student = confirmed_account('lock-student', domain)
    admin = confirmed_account('lock-admin', free_domain)
    unlocked = confirmed_account('lock-unlocked', free_domain)
    token, admin_token = student['access_token'], admin['access_token']
    student_id, admin_id = student['user']['id'], admin['user']['id']
    body = {'display_name':'Synthetic school transfer', 'programme_id':programme_a,
            'admission_year':2026, 'show_section':False, 'show_residence':False}
    own, _ = request('/api/v1/me/profile', token=token)
    assert own['locked_school_id'] == school_a and own['approved_school_ids'] == []
    assert not own['has_profile']
    error, _ = request('/api/v1/me/profile', 'PUT', dict(body, programme_id=programme_b), token, 422)
    assert error['error']['code'] == 'school_locked_to_email_domain'
    assert 'school_change' in error['error']['details']['next_action']
    own, _ = request('/api/v1/me/profile', 'PUT', body, token)
    assert own['school_id'] == school_a and own['campus_id'] == campus_a
    request('/api/v1/me/profile', 'PUT', dict(body, programme_id=programme_c), admin_token)
    # The local-only bootstrap creates a synthetic administrator with an explicit audit.
    sql(f"""BEGIN;
INSERT INTO public.user_roles(user_id,role_code,granted_by) VALUES('{admin_id}','administrator','{admin_id}');
INSERT INTO public.audit_log(actor_id,entity_type,entity_id,action,reason)
VALUES('{admin_id}','user','{admin_id}','local_test_bootstrap','Synthetic domain-lock acceptance administrator');
COMMIT;""")
    support = {'category':'school_change','requested_school_id':school_b,
               'reason':'Transferred to the other school; please verify the change'}
    request('/api/v1/me/support-requests','POST',dict(support, user_id=admin_id),token,422)
    request('/api/v1/me/support-requests','POST',dict(support,reason=' '),token,422)
    rejected, _ = request('/api/v1/me/support-requests','POST',support,token,201)
    assert rejected['requested_school_id'] == school_b
    request('/api/v1/me/support-requests','POST',support,token,409)
    decision = {'approve':True,'reason':'Transfer verified'}
    request(f"/api/v1/admin/support-requests/{rejected['id']}/review",'POST',decision,token,403)
    request(f"/api/v1/admin/support-requests/{rejected['id']}/review",'POST',dict(decision,approve=False,reason='Evidence missing'),admin_token)
    request('/api/v1/me/profile','PUT',dict(body,programme_id=programme_b),token,422)
    approved, _ = request('/api/v1/me/support-requests','POST',support,token,201)
    listing, _ = request('/api/v1/admin/support-requests?category=school_change&per_page=100',token=admin_token)
    assert any(r['id'] == approved['id'] and r['requested_school_id'] == school_b for r in listing['items'])
    request(f"/api/v1/admin/support-requests/{approved['id']}/review",'POST',decision,admin_token)
    request(f"/api/v1/admin/support-requests/{approved['id']}/review",'POST',decision,admin_token,409)
    own, _ = request('/api/v1/me/profile','PUT',dict(body,programme_id=programme_b),token)
    assert own['school_id'] == school_b and own['campus_id'] == campus_b
    assert own['locked_school_id'] == school_a and own['approved_school_ids'] == [school_b]
    request('/api/v1/me/profile','PUT',dict(body,programme_id=programme_c),token,422)
    other, _ = request('/api/v1/me/support-requests',token=unlocked['access_token'],expected=403)
    assert other['error']['code'] == 'profile_incomplete'
    own, _ = request('/api/v1/me/profile','PUT',dict(body,programme_id=programme_c),unlocked['access_token'])
    assert 'locked_school_id' not in own
    own, _ = request('/api/v1/me/profile','PUT',dict(body,programme_id=programme_b),unlocked['access_token'])
    assert own['school_id'] == school_b
    mine, _ = request('/api/v1/me/support-requests',token=token)
    assert {r['status'] for r in mine['items']} == {'approved','rejected'}
    other, _ = request('/api/v1/me/support-requests',token=unlocked['access_token'])
    assert other['items'] == []
    audit, _ = request(f"/api/v1/admin/audit-logs?entity_type=support_request&entity_id={approved['id']}",token=admin_token)
    assert len(audit['items']) == 1
    assert audit['items'][0]['details'] == {'requested_school_id':school_b,'school_override_granted':True}
    assert sql(f"SELECT count(*) FROM public.school_change_overrides WHERE request_id='{approved['id']}' AND user_id='{student_id}' AND school_id='{school_b}' AND approved_by='{admin_id}';",scalar=True).strip() == '1'
    document, _ = request('/api/v1/openapi.json')
    assert 'school_change' in json.dumps(document['paths']['/api/v1/me/support-requests']['post'])
    request('/api/v1/healthz')
    print('PASS: real local Auth confirmation, locked onboarding/update, typed support, rejection/approval, exact-school override, derived campus, private views, audit, NULL mapping and OpenAPI through Kong')
    print('Synthetic local accounts/catalogue/support/audit records retained; no remote services contacted.')


if __name__ == '__main__':
    main()
