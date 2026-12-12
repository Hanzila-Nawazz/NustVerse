import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { assertStudentSchool, canonicalEmail, studentSchool } from '@/lib/student-email';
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
  it.each([
    [sibling, canonical],
    ['aakbar.bese24seecs@seecs.nust.edu.pk', canonical],
    ['AAkbar.BESE24SEECS@SEECS.edu.pk', canonical],
    ['m.ali-khan.bsds23seecs@seecs.edu.pk', 'm.ali-khan.bsds23seecs@student.nust.edu.pk'],
    ['x.bsecon24s3h@s3h.nust.edu.pk', 'x.bsecon24s3h@student.nust.edu.pk'],
  ])('maps %s to %s', async (typed, expected) => expect(await canonicalEmail(db, typed)).toBe(expected));
  it.each([
    ['staff', 'ali.khan@seecs.edu.pk'], ['staff without a dot', 'registrar@seecs.edu.pk'], ['a suffix of another school', 'x.bese24smme@seecs.edu.pk'],
    ['a domain mapped to another school', 'x.bece24nice@nice.edu.pk'], ['an unknown suffix', 'x.bese24abc@seecs.edu.pk'],
    ['an ambiguous abbreviation', 'x.bese24twin@twin.edu.pk'], ['a central domain', 'x.bese24seecs@nust.edu.pk'],
    ['a foreign domain', 'x.bese24seecs@gmail.com'], ['a missing name', '.bese24seecs@seecs.edu.pk'], ['no name at all', 'bese24seecs@seecs.edu.pk'],
    ['a plus tag', 'x+y.bese24seecs@seecs.edu.pk'], ['a long year', 'x.bese2024seecs@seecs.edu.pk'], ['extra text', 'x.bese24seecs.old@seecs.edu.pk'],
    ['the canonical address', canonical],
  ])('keeps %s as typed', async (_case, typed) => expect(await canonicalEmail(db, typed)).toBe(typed));
  it('derives a school only for a student address with one mapped school', async () => {
    expect(await studentSchool(db, canonical)).toBe(seecs);
    for (const email of [sibling, 'ali.khan@student.nust.edu.pk', 'x.bece24nice@student.nust.edu.pk', 'x.bese24twin@student.nust.edu.pk', null, undefined]) expect(await studentSchool(db, email)).toBeNull();
  });
});

describe('auth flows use the student address', () => {
  const credentials = { email: sibling, password: 'synthetic1' };
  it('gives new and existing accounts the same response and mails a reset link only to the student inbox', async () => {
    const fresh = authDeps(), existing = authDeps();
    vi.mocked(existing.auth.register).mockResolvedValue({ exists: true });
    const responses = await Promise.all([fresh, existing].map(deps => auth.register(context(deps), { ...noInput, body: credentials })));
    expect(responses[0]).toEqual({ verification_required: true, email: canonical });
    expect(responses[1]).toEqual(responses[0]);
    for (const deps of [fresh, existing]) {
      expect(deps.auth.register).toHaveBeenCalledExactlyOnceWith({ email: canonical, password: credentials.password });
      expect(deps.auth.requestPasswordReset).not.toHaveBeenCalled();
      await runAfterResponse(deps);
      expect(deps.auth.changePassword).not.toHaveBeenCalled();
    }
    expect(fresh.auth.requestPasswordReset).not.toHaveBeenCalled();
    expect(vi.mocked(existing.auth.requestPasswordReset).mock.calls).toEqual([[canonical]]);
  });
  it('keeps a failed reset email out of the sign-up response', async () => {
    const deps = authDeps();
    vi.mocked(deps.auth.register).mockResolvedValue({ exists: true });
    vi.mocked(deps.auth.requestPasswordReset).mockRejectedValue(new AppError(429, 'rate_limited'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await auth.register(context(deps), { ...noInput, body: credentials })).toEqual({ verification_required: true, email: canonical });
    await runAfterResponse(deps);
    expect(JSON.stringify(log.mock.calls)).not.toContain('aakbar');
  });
  it('tries the student address first and passes the typed one only when it differs', async () => {
    const deps = authDeps();
    await auth.login(context(deps), { ...noInput, body: credentials });
    await auth.login(context(deps), { ...noInput, body: { ...credentials, email: canonical } });
    await auth.login(context(deps), { ...noInput, body: { ...credentials, email: 'ali.khan@seecs.edu.pk' } });
    expect(vi.mocked(deps.auth.login).mock.calls.map(([input]) => [input.email, input.fallbackEmail])).toEqual([[canonical, sibling], [canonical, undefined], ['ali.khan@seecs.edu.pk', undefined]]);
  });
  it('resends to the student inbox and offers a reset link to both own addresses', async () => {
    const deps = authDeps();
    expect(await auth.resendVerification(context(deps), { ...noInput, body: { email: sibling } })).toEqual({ verification_required: true, email: canonical });
    expect(await auth.requestPasswordReset(context(deps), { ...noInput, body: { email: sibling } })).toEqual({ accepted: true, email: canonical });
    await runAfterResponse(deps);
    expect(vi.mocked(deps.auth.resend).mock.calls).toEqual([[{ email: canonical }]]);
    expect(vi.mocked(deps.auth.requestPasswordReset).mock.calls).toEqual([[canonical], [sibling]]);
  });
  it('treats the own sibling address as no change and locks the school of a new student address', async () => {
    let current = canonical, school: string | null = seecs;
    const ctx = context(authDeps(sql => sql.includes('LEFT JOIN public.programmes g') ? [{ email: current, school_id: school }] : []));
    ctx.accessToken = 'caller';
    const checked = () => vi.mocked(ctx.deps.db.query).mock.calls.filter(([sql]) => sql.includes('assert_email_change')).map(([, values]) => values?.[1]);
    const change = (email: string) => auth.requestEmailChange(ctx, { ...noInput, body: { email } });
    expect(await change(sibling)).toEqual({ verification_required: true });
    // No school check either: an approved transfer must not turn the own address into an error.
    expect(checked()).toEqual([]);
    expect(ctx.deps.auth.requestEmailChange).not.toHaveBeenCalled();
    current = sibling;
    await change(sibling);
    expect(ctx.deps.auth.requestEmailChange).toHaveBeenLastCalledWith('caller', canonical);
    expect(checked()).toEqual([canonical]);
    school = smme;
    await expect(change(sibling)).rejects.toMatchObject({ status: 422, code: 'school_locked_to_email_domain' });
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
