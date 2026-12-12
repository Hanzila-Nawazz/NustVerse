import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { endOtherSessions, loadActor, loadTokenActor } from '@/lib/auth';
import { resetConfigForTest } from '@/lib/config';
import { closePool, getPool, withTx } from '@/lib/db';
import { operations as admin } from '@/lib/domain/admin';
import { operations as notifications } from '@/lib/domain/notifications';
import { operations as profiles } from '@/lib/domain/profiles';
import { assertUploadSchool } from '@/lib/domain/resources';
import { studentAccount, studentAddresses, studentSchool } from '@/lib/student-email';
import { context, env, makeDeps } from './helpers';

const enabled = process.env.LOCAL_INTEGRATION === 'true';
const tenant = '1511ab2e-502b-4e2d-bd68-f679f549b5a2';
describe.skipIf(!enabled)('student accounts through restricted API access', () => {
  let owner: Pool, addedStudentDomain = false;
  const [campus, otherCampus, school, other, unmapped, programme, otherProgramme, course, offering, student, session, request] = Array.from({ length: 12 }, () => randomUUID());
  const tag = `q${randomUUID().replace(/\D/g, '').slice(0, 6)}`, suffix = `${tag}a`, otherSuffix = `${tag}b`, unmappedSuffix = `${tag}c`, twin = `${tag}d`;
  const domain = `${suffix}.test`, email = `student.bese24${suffix}@student.nust.edu.pk`;
  const body = { display_name: 'Synthetic student', admission_year: 2026, show_section: false, show_residence: false };
  const ctx = async () => {
    const deps = makeDeps(); deps.db = getPool(); deps.withTx = withTx;
    return context(deps, await loadActor(getPool(), student));
  };
  beforeAll(async () => {
    const dsn = new URL(process.env.API_TEST_DATABASE_URL ?? ''), control = new URL(process.env.API_OWNER_DATABASE_URL ?? '');
    for (const url of [dsn, control]) if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || url.pathname !== '/nustverse_api_test') throw new Error('Disposable loopback database required');
    owner = new Pool({ connectionString: control.toString(), max: 2 });
    for (const [key, value] of Object.entries({ ...env, DATABASE_URL: dsn.toString() })) vi.stubEnv(key, value);
    resetConfigForTest();
    await owner.query('INSERT INTO public.campuses(id,code,name,city) VALUES($1,$2,$3,$4),($5,$6,$7,$4)', [campus, `${tag}A`.toUpperCase(), `Synthetic ${tag} A`, 'Test', otherCampus, `${tag}B`.toUpperCase(), `Synthetic ${tag} B`]);
    for (const [schoolId, campusId, abbreviation] of [[school, campus, suffix], [other, campus, otherSuffix], [unmapped, campus, unmappedSuffix], [randomUUID(), campus, twin], [randomUUID(), otherCampus, twin]]) {
      await owner.query('INSERT INTO public.schools(id,campus_id,name,abbreviation) VALUES($1,$2,$3,$4)', [schoolId, campusId, `School ${abbreviation}`, abbreviation.toUpperCase()]);
    }
    await owner.query('INSERT INTO public.programmes(id,school_id,name,duration_years) VALUES($1,$2,$3,4),($4,$5,$6,4)', [programme, school, `Programme ${suffix}`, otherProgramme, other, `Programme ${otherSuffix}`]);
    addedStudentDomain = (await owner.query("INSERT INTO public.allowed_email_domains(domain) VALUES('student.nust.edu.pk') ON CONFLICT DO NOTHING")).rowCount === 1;
    await owner.query('INSERT INTO public.allowed_email_domains(domain,school_id) VALUES($1,$2),($3,$4),($5,(SELECT id FROM public.schools WHERE campus_id=$6 AND abbreviation=$7))', [domain, school, `${otherSuffix}.test`, other, `${twin}.test`, campus, twin.toUpperCase()]);
    await owner.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [student, email]);
    await owner.query('INSERT INTO auth.sessions(id,user_id) VALUES($1,$2)', [session, student]);
    await owner.query("INSERT INTO auth.identities(provider_id,user_id,provider,identity_data) VALUES($1,$2,'azure',$3)", [student, student, { email, email_verified: true, iss: `https://login.microsoftonline.com/${tenant}/v2.0`, custom_claims: { tid: tenant } }]);
  });
  afterAll(async () => {
    await owner?.query('DELETE FROM public.allowed_email_domains WHERE domain=ANY($1)', [[domain, `${otherSuffix}.test`, `${twin}.test`, ...(addedStudentDomain ? ['student.nust.edu.pk'] : [])]]);
    await closePool(); await owner?.end(); vi.unstubAllEnvs(); resetConfigForTest();
  });
  it('maps only an exact school match and follows the active domain list', async () => {
    const db = getPool(), typed = `student.bese24${suffix}@${domain}`, map = (address: string) => studentAddresses(db, address);
    expect(await map(typed)).toEqual([typed, email]);
    expect(await map(typed.toUpperCase())).toEqual([typed, email]);
    expect(await map(email)).toEqual([email, typed]);
    for (const address of [`ali.khan@${domain}`, `student.bese24${otherSuffix}@${domain}`, `student.bese24${twin}@${twin}.test`, `student.bese24${unmappedSuffix}@${domain}`, `student.bese24${suffix}@gmail.com`]) expect(await map(address)).toEqual([address]);
    await owner.query('UPDATE public.allowed_email_domains SET is_active=false WHERE domain=$1', [domain]);
    expect(await map(typed)).toEqual([typed]);
    expect(await map(email)).toEqual([email]);
    await owner.query('UPDATE public.allowed_email_domains SET is_active=true WHERE domain=$1', [domain]);
    expect(await studentSchool(db, email)).toBe(school);
    for (const value of [unmappedSuffix, twin]) expect(await studentSchool(db, `student.bese24${value}@student.nust.edu.pk`)).toBeNull();
  });
  it('accepts a password session for an account with a linked Azure identity', async () => {
    const token = () => new SignJWT({ session_id: session, amr: [{ method: 'password' }], app_metadata: { provider: 'azure', providers: ['azure', 'email'] } })
      .setProtectedHeader({ alg: 'HS256' }).setIssuer(env.SUPABASE_JWT_ISSUER).setAudience('authenticated').setSubject(student).setIssuedAt().setExpirationTime('5m')
      .sign(new TextEncoder().encode(env.SUPABASE_JWT_SECRET));
    expect(await loadTokenActor(getPool(), await token())).toMatchObject({ id: student, emailVerified: true });
    await owner.query("UPDATE auth.identities SET identity_data=jsonb_set(identity_data,'{custom_claims,tid}','\"other\"') WHERE user_id=$1", [student]);
    await expect(loadTokenActor(getPool(), await token())).rejects.toMatchObject({ status: 403, code: 'azure_tenant_not_allowed' });
    await owner.query("UPDATE auth.identities SET identity_data=jsonb_set(identity_data,'{custom_claims,tid}',to_jsonb($2::text)) WHERE user_id=$1", [student, tenant]);
  });
  it('locks the profile and uploads to the suffix school until an approved change', async () => {
    expect(await profiles.getMyProfile(await ctx())).toMatchObject({ locked_school_id: school, approved_school_ids: [] });
    const put = async (programme_id: string) => profiles.upsertMyProfile(await ctx(), { params: {}, query: {}, body: { ...body, programme_id } });
    await expect(put(otherProgramme)).rejects.toMatchObject({ status: 422, code: 'school_locked_to_email_domain' });
    expect(await put(programme)).toMatchObject({ school_id: school, locked_school_id: school });
    await owner.query("INSERT INTO public.courses(id,school_id,code,title) VALUES($1,$2,$3,'Synthetic course')", [course, other, `${tag}101`.toUpperCase()]);
    await owner.query('INSERT INTO public.course_offerings(id,course_id) VALUES($1,$2)', [offering, course]);
    const upload = () => withTx(tx => assertUploadSchool(tx, { id: student, roles: ['student'] }, offering));
    await expect(upload()).rejects.toMatchObject({ status: 403, code: 'school_locked' });
    await owner.query("INSERT INTO public.support_requests(id,user_id,category,requested_school_id,reason) VALUES($1,$2,'school_change',$3,'Synthetic transfer')", [request, student, other]);
    expect((await owner.query('SELECT school_change_domain FROM public.support_requests WHERE id=$1', [request])).rows[0].school_change_domain).toBe('student.nust.edu.pk');
    await owner.query("INSERT INTO public.school_change_overrides(request_id,user_id,school_id,email_domain,approved_by,reason) VALUES($1,$2,$3,'student.nust.edu.pk',$2,'Synthetic approval')", [request, student, other]);
    expect(await put(otherProgramme)).toMatchObject({ school_id: other, locked_school_id: school, approved_school_ids: [other] });
    await expect(upload()).resolves.toBeUndefined();
  });
  it('opens one account from both verified addresses', async () => {
    const db = getPool(), typed = `student.bese24${suffix}@${domain}`, sibling = randomUUID(), siblingSession = randomUUID();
    await owner.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [sibling, typed]);
    await owner.query('INSERT INTO auth.sessions(id,user_id) VALUES($1,$2)', [siblingSession, sibling]);
    // An unverified address opens nothing but itself.
    expect(await loadActor(db, sibling, siblingSession)).toMatchObject({ id: sibling, emailVerified: false, hasProfile: false });
    const save = async (email_to?: string) => notifications.putPreferences(await ctx(), { params: {}, query: {}, body: { email_enabled: true, email_to } });
    expect(await notifications.getPreferences(await ctx())).toEqual({ user_id: student, email_enabled: true, email_to: email,
      addresses: [{ email, verified: true }, { email: typed, verified: false }] });
    await expect(save(typed)).rejects.toMatchObject({ status: 422 });
    await owner.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [sibling]);
    const opened = await loadActor(db, sibling, siblingSession);
    expect(opened).toEqual({ ...await loadActor(db, student), linked: true });
    expect(opened).toMatchObject({ id: student, hasProfile: true });
    expect([await studentAccount(db, typed), await studentAccount(db, email)]).toEqual([student, student]);
    await expect(loadActor(db, sibling, randomUUID())).rejects.toMatchObject({ status: 401 });
    // Email follows the chosen address, and only while it is verified.
    await expect(save(`other.bese24${suffix}@${domain}`)).rejects.toMatchObject({ status: 422 });
    expect(await save(typed)).toMatchObject({ email_to: typed, email_enabled: true });
    expect(await save()).toMatchObject({ email_to: typed });
    await owner.query('UPDATE auth.users SET email_confirmed_at=NULL WHERE id=$1', [sibling]);
    expect(await notifications.getPreferences(await ctx())).toMatchObject({ email_to: email });
    await owner.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [sibling]);
    // Suspension follows the account, and an unverified account is never handed out.
    await owner.query("UPDATE public.profiles SET suspended_at=now(),suspension_reason='Synthetic suspension' WHERE id=$1", [student]);
    expect(await loadActor(db, sibling, siblingSession)).toMatchObject({ id: student, suspended: true });
    await owner.query('UPDATE public.profiles SET suspended_at=NULL,suspension_reason=NULL WHERE id=$1', [student]);
    // Another student, and an address of another school, stay separate.
    const stranger = randomUUID();
    await owner.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [stranger, `other.bese24${suffix}@${domain}`]);
    expect(await loadActor(db, stranger)).toMatchObject({ id: stranger, hasProfile: false });
    expect(await loadActor(db, stranger)).not.toHaveProperty('linked');
    // Two accounts that already have profiles are never merged.
    await owner.query("INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES($1,'Second profile',$2,2026)", [sibling, programme]);
    expect(await loadActor(db, sibling, siblingSession)).toMatchObject({ id: sibling });
    expect(await loadActor(db, student)).toMatchObject({ id: student });
  });
  it('tells the student when a support request is decided and keeps it in the administrator list', async () => {
    const reviewer = randomUUID(), asked = randomUUID();
    await owner.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())", [reviewer, `reviewer.bese24${suffix}@student.nust.edu.pk`]);
    await owner.query("INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES($1,'Synthetic reviewer',$2,2026)", [reviewer, programme]);
    await owner.query("INSERT INTO public.user_roles(user_id,role_code) VALUES($1,'administrator') ON CONFLICT DO NOTHING", [reviewer]);
    await owner.query("INSERT INTO public.support_requests(id,user_id,category,reason) VALUES($1,$2,'feedback','Synthetic feedback')", [asked, student]);
    const deps = makeDeps(); deps.db = getPool(); deps.withTx = withTx;
    const staff = context(deps, await loadActor(getPool(), reviewer));
    await admin.reviewSupport(staff, { params: { id: asked }, query: {}, body: { approve: false, reason: 'Synthetic reason' } });
    const inbox = await notifications.notifications(await ctx(), { params: {}, query: { page: 1, per_page: 20 }, body: undefined });
    expect(inbox.items).toContainEqual(expect.objectContaining({ kind: 'request_rejected', entity_id: asked, payload: { status: 'rejected', request: 'feedback' } }));
    expect((await notifications.notifications(staff, { params: {}, query: { page: 1, per_page: 20 }, body: undefined })).items).toHaveLength(0);
    // The relay carries resource events only, so this event must not wait in the outbox.
    expect((await owner.query('SELECT count(*)::int AS n FROM public.event_outbox WHERE entity_id=$1 AND delivered_at IS NULL', [asked])).rows[0].n).toBe(0);
    const listed = await admin.adminSupport(staff, { params: {}, query: { page: 1, per_page: 100 }, body: undefined });
    expect(listed.items).toContainEqual(expect.objectContaining({ id: asked, status: 'rejected', reviewer_name: 'Synthetic reviewer', review_reason: 'Synthetic reason' }));
    const logged = await admin.auditLogs(staff, { params: {}, query: { page: 1, per_page: 20, entity_id: asked }, body: undefined });
    expect(logged.items).toMatchObject([{ action: 'rejected', entity_name: 'Feedback, Synthetic student' }]);
  });
  it('ends older sessions of the same account when a new one starts', async () => {
    const db = getPool(), tail = `bese24${suffix}`;
    const person = async (local: string, host: string, profile: boolean) => {
      const key = randomUUID();
      await owner.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [key, `${local}.${tail}@${host}`]);
      if (profile) await owner.query("INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES($1,'Synthetic session student',$2,2026)", [key, programme]);
      return key;
    };
    const open = async (user: string, age: string) => {
      const key = randomUUID();
      await owner.query('INSERT INTO auth.sessions(id,user_id,created_at) VALUES($1,$2,now()-$3::interval)', [key, user, age]);
      return key;
    };
    const token = (key: string) => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ session_id: key })).toString('base64url')}.c2ln`;
    const main = await person('single', 'student.nust.edu.pk', true), linked = await person('single', domain, false), stranger = await person('someone', domain, true);
    const old = await open(main, '2 hours'), otherAddress = await open(linked, '1 hour'), unrelated = await open(stranger, '3 hours'), latest = await open(main, '1 minute');
    await endOtherSessions(db, token(latest));
    for (const [user, key] of [[main, old], [linked, otherAddress]]) await expect(loadActor(db, user, key)).rejects.toMatchObject({ status: 401 });
    expect(await loadActor(db, main, latest)).toMatchObject({ id: main });
    expect(await loadActor(db, stranger, unrelated)).toMatchObject({ id: stranger });
    // The older of two sign-ins made at the same moment never ends the newer one.
    const first = await open(main, '20 seconds'), second = await open(linked, '10 seconds');
    await Promise.all([endOtherSessions(db, token(first)), endOtherSessions(db, token(second))]);
    expect(await loadActor(db, linked, second)).toMatchObject({ id: main, linked: true });
    await expect(loadActor(db, main, first)).rejects.toMatchObject({ status: 401 });
  });
});
