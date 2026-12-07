import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { schemas } from '@/lib/validation';
import { operations as profiles } from '@/lib/domain/profiles';
import { operations as support } from '@/lib/domain/support';
import { apiRoute } from '@/lib/http';
import { toAppError } from '@/lib/errors';
import { context, makeDeps, id, otherId } from './helpers';

describe('institutional school lock API contract', () => {
  it.each([
    { category: 'school_change', reason: 'Transfer' },
    { category: 'school_change', requested_school_id: id, requested_year: 2025, reason: 'Transfer' },
    { category: 'feedback', requested_school_id: id, reason: 'Feedback' },
    { category: 'school_change', requested_school_id: 'bad', reason: 'Transfer' },
    { category: 'school_change', requested_school_id: id, reason: ' ' },
    { category: 'school_change', requested_school_id: id, reason: 'Transfer', user_id: otherId },
  ])('rejects malformed or forged school requests: %j', body => {
    expect(schemas.createSupport.body.safeParse(body).success).toBe(false);
  });
  it('validates typed requests and admin category filtering', () => {
    expect(schemas.createSupport.body.parse({ category: 'school_change', requested_school_id: id, reason: '  Transferred  ' })).toEqual({category:'school_change',requested_school_id:id,reason:'Transferred'});
    expect(schemas.adminSupport.query.safeParse({ category:'school_change' }).success).toBe(true);
  });
  it('binds the request to the actor and preserves the requested school', async () => {
    const deps = makeDeps((sql, values) => sql.startsWith('INSERT') ? [{id, user_id:values[0], category:values[1], requested_school_id:values[3], reason:values[4]}] : []);
    const result = await support.createSupport(context(deps), {params:{},query:{},body:{category:'school_change',requested_school_id:otherId,reason:'Transferred'}});
    expect(result).toMatchObject({user_id:id,requested_school_id:otherId});
  });
  it('returns a clear HTTP error and stops before writing a mismatched profile', async () => {
    const deps = makeDeps(sql => {
      if (sql.includes('WHERE g.id=$1')) return [{id:otherId}];
      if (sql.includes('assert_profile_school')) throw {code:'23514',constraint:'profiles_email_domain_school_lock'};
      return [];
    });
    const handler = apiRoute('upsertMyProfile','Verified',schemas.upsertMyProfile,profiles.upsertMyProfile,deps);
    const response = await handler(new NextRequest('http://local/api/v1/me/profile',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({display_name:'Student',programme_id:otherId,admission_year:2026,show_section:false,show_residence:false})}),{params:Promise.resolve({})});
    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatchObject({code:'school_locked_to_email_domain',details:{next_action:expect.stringContaining('school_change')}});
    expect(vi.mocked(deps.db.query).mock.calls.some(([sql])=>sql.startsWith('INSERT INTO public.profiles'))).toBe(false);
    expect(deps.invalidateActor).not.toHaveBeenCalled();
  });
  it('keeps other constraint errors generic and stale-domain decisions explicit', () => {
    expect(toAppError({code:'23514',constraint:'other'}).code).toBe('validation_error');
    expect(toAppError({code:'P0001',message:'Requester email domain changed; submit a new school change request'},'reviewSupport')).toMatchObject({status:409,code:'school_change_domain_changed'});
  });
});
