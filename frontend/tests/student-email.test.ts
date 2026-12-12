import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { assertStudentSchool, studentAccount, studentAddresses, studentSchool } from '@/lib/student-email';
import { operations as auth } from '@/lib/domain/auth';
import { operations as profiles } from '@/lib/domain/profiles';
import { assertUploadSchool } from '@/lib/domain/resources';
import { AppError } from '@/lib/errors';
import { actor, context, id, makeDeps, otherId, ownProfile, result } from './helpers';

const seecs = id, smme = otherId, scee = '33333333-3333-4333-8333-333333333333';
const schools: Record<string, string[]> = { seecs: [seecs], smme: [smme], scee: [scee], nice: ['44444444-4444-4444-8444-444444444444'], s3h: ['55555555-5555-4555-8555-555555555555'], twin: [seecs, smme] };
const domains: Record<string, string | null> = { 'student.nust.edu.pk': null, 'nust.edu.pk': null, 'seecs.edu.pk': seecs, 'seecs.nust.edu.pk': seecs, 'smme.edu.pk': smme, 'nice.edu.pk': scee, 's3h.nust.edu.pk': schools.s3h[0], 'twin.edu.pk': seecs };
/** Answers the two helper queries from the catalogue above; integration tests run the real SQL. */
function catalogue(sql: string, values: unknown[]) {
  if (sql.includes('app_private.student_addresses')) return [{ addresses: values[0] === canonical ? [canonical, sibling] : values[0] === sibling ? [sibling, canonical] : [values[0]] }];
  if (!sql.includes('lower(s.abbreviation)=$1')) return undefined;
  return (schools[values[0] as string] ?? []).map(school => ({
    id: school, mapped: Object.values(domains).includes(school), matches: domains[values[1] as string] === school,
  }));
}
const db = { query: vi.fn(async (sql: string, values: unknown[] = []) => result(catalogue(sql, values) ?? [])) };
const canonical = 'aakbar.bese24seecs@student.nust.edu.pk', sibling = 'aakbar.bese24seecs@seecs.edu.pk';
const noInput = { params: {}, query: {}, body: undefined };
function authDeps(extra: (sql: string) => Record<string, unknown>[] = () => []) {
  return makeDeps((sql, values) => catalogue(sql, values) ?? (sql.includes('is_allowed_registration_email') ? [{ allowed: true }] : extra(sql)));
}
async function runAfterResponse(deps: ReturnType<typeof makeDeps>) {
  for (const [task] of vi.mocked(deps.afterResponse).mock.calls) await task();
}

describe('one address per student', () => {
  it.each(['ali.khan@seecs.edu.pk', '.bese24seecs@seecs.edu.pk', 'bese24seecs@seecs.edu.pk', 'x+y.bese24seecs@seecs.edu.pk', 'x.bese2024seecs@seecs.edu.pk', 'x.bese24seecs.old@seecs.edu.pk'])('treats %s as a single address without a lookup', async email => {
    const query = vi.fn();
    expect(await studentAddresses({ query }, email)).toEqual([email]);
    expect(await studentAccount({ query }, email)).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
  it('derives a school only for a student address with one mapped school', async () => {
    expect(await studentSchool(db, canonical)).toBe(seecs);
    for (const email of [sibling, 'ali.khan@student.nust.edu.pk', 'x.bece24nice@student.nust.edu.pk', 'x.bese24twin@student.nust.edu.pk', null, undefined]) expect(await studentSchool(db, email)).toBeNull();
  });
});

describe('email goes to the typed address', () => {
  const credentials = { email: sibling, password: 'synthetic1' };
  it.each([sibling, canonical])('signs up %s with the same response for new and existing accounts', async email => {
    const fresh = authDeps(), existing = authDeps();
    vi.mocked(existing.auth.register).mockResolvedValue({ exists: true });
    const responses = await Promise.all([fresh, existing].map(deps => auth.register(context(deps), { ...noInput, body: { email } })));
    expect(responses[0]).toEqual({ verification_required: true, email });
    expect(responses[1]).toEqual(responses[0]);
    for (const deps of [fresh, existing]) {
      expect(deps.auth.register).toHaveBeenCalledExactlyOnceWith({ email });
      expect(deps.auth.requestPasswordReset).not.toHaveBeenCalled();
      await runAfterResponse(deps);
      expect(deps.auth.changePassword).not.toHaveBeenCalled();
    }
    expect(fresh.auth.requestPasswordReset).not.toHaveBeenCalled();
    expect(vi.mocked(existing.auth.requestPasswordReset).mock.calls).toEqual([[email]]);
  });
  it('keeps a failed reset email out of the sign-up response', async () => {
    const deps = authDeps();
    vi.mocked(deps.auth.register).mockResolvedValue({ exists: true });
    vi.mocked(deps.auth.requestPasswordReset).mockRejectedValue(new AppError(429, 'rate_limited'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await auth.register(context(deps), { ...noInput, body: { email: sibling } })).toEqual({ verification_required: true, email: sibling });
    await runAfterResponse(deps);
    expect(JSON.stringify(log.mock.calls)).not.toContain('aakbar');
  });
  it('signs in with the typed address first, then the other address of the same student', async () => {
    const deps = authDeps();
    for (const email of [sibling, canonical, 'ali.khan@seecs.edu.pk']) await auth.login(context(deps), { ...noInput, body: { ...credentials, email } });
    expect(vi.mocked(deps.auth.login).mock.calls.map(([input]) => input.emails)).toEqual([[sibling, canonical], [canonical, sibling], ['ali.khan@seecs.edu.pk']]);
  });
  it('resends and resets to the typed address only', async () => {
    const deps = authDeps();
    expect(await auth.resendVerification(context(deps), { ...noInput, body: { email: sibling } })).toEqual({ verification_required: true, email: sibling });
    expect(await auth.requestPasswordReset(context(deps), { ...noInput, body: { email: sibling } })).toEqual({ accepted: true, email: sibling });
    await runAfterResponse(deps);
    expect(vi.mocked(deps.auth.resend).mock.calls).toEqual([[{ email: sibling }]]);
    expect(vi.mocked(deps.auth.requestPasswordReset).mock.calls).toEqual([[sibling]]);
    expect(deps.auth.register).not.toHaveBeenCalled();
  });
  it('lets a student with an account set a password from an address that has no sign-in yet', async () => {
    const withAccount = (sql: string) => sql.includes('app_private.student_account') ? [{ id }] : [];
    const fresh = authDeps(withAccount), existing = authDeps(withAccount);
    vi.mocked(existing.auth.register).mockResolvedValue({ exists: true });
    for (const deps of [fresh, existing]) {
      expect(await auth.requestPasswordReset(context(deps), { ...noInput, body: { email: sibling } })).toEqual({ accepted: true, email: sibling });
      await runAfterResponse(deps);
      expect(deps.auth.register).toHaveBeenCalledExactlyOnceWith({ email: sibling });
    }
    expect(fresh.auth.requestPasswordReset).not.toHaveBeenCalled();
    expect(vi.mocked(existing.auth.requestPasswordReset).mock.calls).toEqual([[sibling]]);
  });
  it('changes the main address only from its own session', async () => {
    const ctx = context(authDeps(sql => sql.includes('LEFT JOIN public.programmes g') ? [{ email: canonical, school_id: seecs }] : []));
    ctx.accessToken = 'caller';
    const change = (email: string) => auth.requestEmailChange(ctx, { ...noInput, body: { email } });
    // The other address already opens this account.
    expect(await change(sibling)).toEqual({ verification_required: true });
    expect(ctx.deps.auth.requestEmailChange).not.toHaveBeenCalled();
    await change('new.name@seecs.edu.pk');
    expect(ctx.deps.auth.requestEmailChange).toHaveBeenCalledExactlyOnceWith('caller', 'new.name@seecs.edu.pk');
    await expect(change('x.bese24smme@student.nust.edu.pk')).rejects.toMatchObject({ status: 422, code: 'school_locked_to_email_domain' });
    ctx.actor = { ...actor, linked: true };
    await expect(change('new.name@seecs.edu.pk')).rejects.toMatchObject({ status: 409, code: 'main_address_required' });
    expect(ctx.deps.auth.requestEmailChange).toHaveBeenCalledOnce();
  });
});

describe('school lock for student addresses', () => {
  it('accepts the suffix school or an approved override only', async () => {
    const overrides = { query: vi.fn(async (sql: string, values: unknown[] = []) => result(catalogue(sql, values) ?? [{ ok: 1 }])) };
    await expect(assertStudentSchool(db, id, canonical, seecs)).resolves.toBeUndefined();
    await expect(assertStudentSchool(db, id, canonical, smme)).rejects.toMatchObject({ code: 'school_locked_to_email_domain', details: { next_action: expect.stringContaining('school_change') } });
    await expect(assertStudentSchool(overrides, id, canonical, smme)).resolves.toBeUndefined();
    expect(overrides.query).toHaveBeenLastCalledWith(expect.stringContaining('school_change_overrides'), [id, 'student.nust.edu.pk', smme]);
  });
  it('shows the lock on the profile and stops a mismatched profile before writing', async () => {
    const deps = makeDeps((sql, values) => catalogue(sql, values) ?? (sql.includes('WHERE g.id=$1') ? [{ id, school_id: smme, email: canonical }] : sql.includes('u.email,') ? [{ ...ownProfile, email: canonical, locked_school_id: null }] : []));
    expect((await profiles.getMyProfile(context(deps))).locked_school_id).toBe(seecs);
    await expect(profiles.upsertMyProfile(context(deps), { ...noInput, body: { display_name: 'Student', programme_id: id, admission_year: 2026, show_section: false, show_residence: false } })).rejects.toMatchObject({ code: 'school_locked_to_email_domain' });
    expect(vi.mocked(deps.db.query).mock.calls.some(([sql]) => sql.startsWith('INSERT INTO public.profiles'))).toBe(false);
  });
  it('locks uploads by the suffix school', async () => {
    const tx = (row: object) => ({ query: vi.fn(async (sql: string, values: unknown[] = []) => result(catalogue(sql, values) ?? [{ locked_school_id: null, email: canonical, approved: false, ...row }])) } as unknown as PoolClient);
    await expect(assertUploadSchool(tx({ school_id: smme }), actor, id)).rejects.toMatchObject({ status: 403, code: 'school_locked' });
    await expect(assertUploadSchool(tx({ school_id: seecs }), actor, id)).resolves.toBeUndefined();
    await expect(assertUploadSchool(tx({ school_id: smme, approved: true }), actor, id)).resolves.toBeUndefined();
    await expect(assertUploadSchool(tx({ school_id: smme, email: null }), actor, id)).resolves.toBeUndefined();
  });
});
