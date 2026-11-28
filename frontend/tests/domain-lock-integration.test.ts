import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Pool } from 'pg';
import { getPool, withTx, closePool } from '@/lib/db';
import { loadActor } from '@/lib/auth';
import { resetConfigForTest } from '@/lib/config';
import { operations as profiles } from '@/lib/domain/profiles';
import { operations as support } from '@/lib/domain/support';
import { operations as admin } from '@/lib/domain/admin';
import { schemas } from '@/lib/validation';
import { toAppError } from '@/lib/errors';
import { context, makeDeps, env } from './helpers';

const enabled = process.env.LOCAL_INTEGRATION === 'true';
describe.skipIf(!enabled)('school lock through restricted API transactions', () => {
  let owner: Pool;
  const student = randomUUID(), administrator = randomUUID(), campus = randomUUID();
  const a = randomUUID(), b = randomUUID(), c = randomUUID();
  const pa = randomUUID(), pb = randomUUID(), pc = randomUUID();
  const domain = `lock-${randomUUID()}.test`;
  const empty = {params:{},query:{},body:undefined};
  const body = {display_name:'Synthetic lock student',admission_year:2026,show_section:false,show_residence:false};
  beforeAll(async () => {
    const dsn = new URL(process.env.API_TEST_DATABASE_URL ?? '');
    const control = new URL(process.env.API_OWNER_DATABASE_URL ?? '');
    for (const u of [dsn,control]) if(u.protocol!=='postgresql:' || u.hostname!=='127.0.0.1' || u.pathname!=='/nustverse_api_test') throw new Error('Disposable loopback database required');
    if(!['api_fixture','nustverse_api'].includes(dsn.username) || control.username!=='postgres') throw new Error('Unexpected fixture roles');
    owner = new Pool({connectionString:control.toString(),max:2});
    for(const [k,v] of Object.entries({...env,DATABASE_URL:dsn.toString()})) vi.stubEnv(k,v);
    resetConfigForTest();
    await owner.query('INSERT INTO public.campuses(id,code,name,city) VALUES($1,$2,$3,$4)',[campus,`L${randomUUID().slice(0,7).toUpperCase()}`,'Synthetic lock campus','Test']);
    for(const [school,programme,name] of [[a,pa,'A'],[b,pb,'B'],[c,pc,'C']]) {
      await owner.query('INSERT INTO public.schools(id,campus_id,name,abbreviation) VALUES($1,$2,$3,$4)',[school,campus,`School ${name}`,name]);
      await owner.query('INSERT INTO public.programmes(id,school_id,name,duration_years) VALUES($1,$2,$3,4)',[programme,school,`Programme ${name}`]);
    }
    await owner.query('INSERT INTO public.allowed_email_domains(domain,school_id) VALUES($1,$2)',[domain,a]);
    await owner.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now()),($3,$4,now())',[student,`student@${domain}`,administrator,`admin@${domain}`]);
    await owner.query('INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES($1,$2,$3,2026)',[administrator,'Synthetic lock admin',pa]);
    await owner.query("INSERT INTO public.user_roles(user_id,role_code) VALUES($1,'administrator')",[administrator]);
  });
  afterAll(async () => {
    // Remove the extra administrator/domain so other integration files retain their baseline.
    await owner?.query('DELETE FROM public.user_roles WHERE user_id=$1 AND role_code=$2',[administrator,'administrator']);
    await owner?.query('DELETE FROM public.allowed_email_domains WHERE domain=$1',[domain]);
    await closePool(); await owner?.end(); vi.unstubAllEnvs(); resetConfigForTest();
  });
  async function ctx(subject=student) {
    const deps=makeDeps(); deps.db=getPool(); deps.withTx=withTx;
    return context(deps,await loadActor(getPool(),subject));
  }
  it('rejects cross-school initial completion and exposes onboarding constraints', async () => {
    const before=await profiles.getMyProfile(await ctx());
    expect(before).toMatchObject({has_profile:false,locked_school_id:a,approved_school_ids:[]});
    await expect(profiles.upsertMyProfile(await ctx(),{...empty,body:{...body,programme_id:pb}})).rejects.toHaveProperty('constraint','profiles_email_domain_school_lock');
    expect((await profiles.getMyProfile(await ctx())).has_profile).toBe(false);
    const completed=await profiles.upsertMyProfile(await ctx(),{...empty,body:{...body,programme_id:pa}});
    expect(completed.school_id).toBe(a);
  });
  it('keeps rejected requests private and refuses changes until an audited approval wins a review race', async () => {
    const submitted={...empty,body:{category:'school_change' as const,requested_school_id:b,reason:'Transferred schools'}};
    const rejected=await support.createSupport(await ctx(),submitted);
    await expect(support.createSupport(await ctx(),submitted)).rejects.toHaveProperty('code','23505');
    await expect(admin.reviewSupport(await ctx(),{...empty,params:{id:rejected.id},body:{approve:true,reason:'Student cannot review'}})).rejects.toHaveProperty('status',403);
    await admin.reviewSupport(await ctx(administrator),{...empty,params:{id:rejected.id},body:{approve:false,reason:'Evidence missing'}});
    await expect(profiles.upsertMyProfile(await ctx(),{...empty,body:{...body,programme_id:pb}})).rejects.toHaveProperty('constraint','profiles_email_domain_school_lock');
    const request=await support.createSupport(await ctx(),submitted);
    const attempts=await Promise.allSettled([true,true].map(async approve=>admin.reviewSupport(await ctx(administrator),{...empty,params:{id:request.id},body:{approve,reason:'Registrar confirmed'}})));
    expect(attempts.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect((await owner.query('SELECT * FROM public.school_change_overrides WHERE request_id=$1',[request.id])).rows).toHaveLength(1);
    const audit=(await owner.query('SELECT * FROM public.audit_log WHERE entity_id=$1',[request.id])).rows;
    expect(audit).toHaveLength(1); expect(audit[0]).toMatchObject({actor_id:administrator,action:'approved',reason:'Registrar confirmed'});
    const updated=await profiles.upsertMyProfile(await ctx(),{...empty,body:{...body,programme_id:pb}});
    expect(updated).toMatchObject({school_id:b,campus_id:campus,locked_school_id:a,approved_school_ids:[b]});
    expect(schemas.getMyProfile.responses[200].safeParse(updated).success).toBe(true);
    await expect(profiles.upsertMyProfile(await ctx(),{...empty,body:{...body,programme_id:pc}})).rejects.toHaveProperty('constraint','profiles_email_domain_school_lock');
    const mine=await support.listMySupport(await ctx(),{...empty,query:{page:1,per_page:20}});
    expect(mine.items).toHaveLength(2);
    expect(mine.items.every(r=>r.requested_school_id===b)).toBe(true);
    expect((await support.listMySupport(await ctx(administrator),{...empty,query:{page:1,per_page:20}})).items).toHaveLength(0);
    const listed=await admin.adminSupport(await ctx(administrator),{...empty,query:{page:1,per_page:100,category:'school_change'}});
    expect(listed.items.some(r=>(r as {id:string}).id===request.id)).toBe(true);
  });
  it('fences profile changes against a concurrent domain remap without leaving invalid data', async () => {
    // Changing the domain to C conflicts with the existing admin in A, so it must roll back.
    const attempts=await Promise.allSettled([
      profiles.upsertMyProfile(await ctx(),{...empty,body:{...body,programme_id:pa}}),
      owner.query('UPDATE public.allowed_email_domains SET school_id=$1 WHERE domain=$2',[c,domain]),
    ]);
    expect(attempts[0].status).toBe('fulfilled');expect(attempts[1].status).toBe('rejected');
    const result=attempts[1]; if(result.status==='rejected') expect(toAppError(result.reason).code).toBe('school_locked_to_email_domain');
    expect((await profiles.getMyProfile(await ctx())).school_id).toBe(a);
  });
  it('replays SQL enforcement and privilege regressions against the disposable fixture', async () => {
    await owner.query(readFileSync('../supabase/tests/domain_school_lock.sql','utf8'));
  });
});
