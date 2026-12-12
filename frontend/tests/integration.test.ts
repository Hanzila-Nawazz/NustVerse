import { describe,it,expect,beforeAll,afterAll,vi } from 'vitest';
import { Pool } from 'pg';
import { getPool,withTx,closePool } from '@/lib/db';
import { loadActor } from '@/lib/auth';
import { resetConfigForTest } from '@/lib/config';
import { operations as profiles } from '@/lib/domain/profiles';
import { operations as catalogue } from '@/lib/domain/catalogue';
import { operations as support } from '@/lib/domain/support';
import { operations as resources } from '@/lib/domain/resources';
import { operations as auth } from '@/lib/domain/auth';
import { schemas } from '@/lib/validation';
import { env,id,otherId,context,makeDeps } from './helpers';
const integration=process.env.LOCAL_INTEGRATION==='true';
function fixtureUrl(key:string,role:string):string {
  const url=new URL(process.env[key]??'');
  const roles=role==='api_fixture'?['api_fixture','nustverse_api']:[role];
  if(url.protocol!=='postgresql:'||url.hostname!=='127.0.0.1'||!roles.includes(url.username)||url.pathname!=='/nustverse_api_test') throw new Error('Integration requires disposable loopback fixture URLs');
  return url.toString();
}
describe.skipIf(!integration)('disposable PostgreSQL migration and API integration',()=>{
  beforeAll(()=>{
    const dsn=fixtureUrl('API_TEST_DATABASE_URL','api_fixture');fixtureUrl('API_DENIED_DATABASE_URL','api_denied');
    for(const[k,v]of Object.entries({...env,DATABASE_URL:dsn}))vi.stubEnv(k,v);resetConfigForTest();
  });
  afterAll(async()=>{await closePool();vi.unstubAllEnvs();resetConfigForTest();});
  async function ctx(subject=id){const deps=makeDeps();deps.db=getPool();deps.withTx=withTx;return context(deps,await loadActor(getPool(),subject));}
  const empty={params:{},query:{},body:undefined};
  const page={page:1,per_page:20};
  const adminId='33333333-3333-4333-8333-333333333333';
  it('uses the Auth lookup while direct Auth access and browser access are denied',async()=>{
    const denied=new Pool({connectionString:fixtureUrl('API_DENIED_DATABASE_URL','api_denied')});
    try{
      await expect(denied.query('SELECT id FROM public.profiles')).rejects.toHaveProperty('code','42501');
      await expect(denied.query('SELECT id FROM app_private.auth_user($1)',[id])).rejects.toHaveProperty('code','42501');
    }finally{await denied.end();}
    await expect(getPool().query('SELECT id FROM auth.users WHERE id=$1',[id])).rejects.toHaveProperty('code','42501');
    await expect(getPool().query("UPDATE auth.users SET email='private@example.test' WHERE id=$1",[id])).rejects.toHaveProperty('code','42501');
    await expect(loadActor(getPool(),id)).resolves.toMatchObject({id,emailVerified:true});
    await expect(loadActor(getPool(),'ffffffff-1111-4111-8111-333333333333')).rejects.toMatchObject({status:401});
    const grants=await getPool().query("SELECT has_table_privilege('anon','public.profiles','SELECT') AS allowed");expect(grants.rows[0].allowed).toBe(false);
  });
  it('onboards through active hierarchy, assigns Student and enforces one batch correction under a race',async()=>{
    const before=await profiles.getMyProfile(await ctx());expect(before.has_profile).toBe(false);
    const completed=await profiles.upsertMyProfile(await ctx(),{...empty,body:{display_name:'Synthetic student',programme_id:id,admission_year:2026,section:'A',residence:'hostellite',show_section:false,show_residence:false}});
    expect(schemas.getMyProfile.responses[200].safeParse(JSON.parse(JSON.stringify(completed))).success).toBe(true);expect(completed.roles).toEqual(['student']);
    const attempts=await Promise.allSettled([2025,2024].map(async admission_year=>profiles.changeOwnBatch(await ctx(),{...empty,body:{admission_year}})));
    expect(attempts.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    const final=await profiles.getMyProfile(await ctx());expect(final.batch_self_changes).toBe(1);
    await profiles.changeOwnBatch(await ctx(),{...empty,body:{admission_year:final.admission_year!}});
    const publicDto=await profiles.getPublicProfile(await ctx(),{...empty,params:{id}});expect(publicDto).not.toHaveProperty('section');expect(publicDto).not.toHaveProperty('email');
  });
  it('stores avatar keys only under the owning profile and signs them in profile responses',async()=>{
    const key=`${id}/eeeeeeee-1111-4111-8111-111111111111`;
    await expect(getPool().query("UPDATE public.profiles SET avatar_object_key=$2,avatar_content_type='image/png',avatar_updated_at=now() WHERE id=$1",[id,`${otherId}/eeeeeeee-1111-4111-8111-111111111111`])).rejects.toHaveProperty('code','23514');
    await expect(getPool().query("UPDATE public.profiles SET avatar_object_key=$2,avatar_content_type='image/svg+xml',avatar_updated_at=now() WHERE id=$1",[id,key])).rejects.toHaveProperty('code','23514');
    await expect(getPool().query('UPDATE public.profiles SET avatar_object_key=$2 WHERE id=$1',[id,key])).rejects.toHaveProperty('code','23514');
    await getPool().query("UPDATE public.profiles SET avatar_object_key=$2,avatar_content_type='image/png',avatar_updated_at=now() WHERE id=$1",[id,key]);
    const mine=await profiles.getMyProfile(await ctx());
    expect(new URL(mine.avatar_url!).pathname).toBe(`/avatars/${key}`);expect(mine).not.toHaveProperty('avatar_object_key');
    expect(schemas.getMyProfile.responses[200].safeParse(mine).success).toBe(true);
    const shown=await profiles.getPublicProfile(await ctx(otherId),{...empty,params:{id}});
    expect(new URL(shown.avatar_url!).searchParams.get('response-content-type')).toBe('image/png');
    // Storage is not running here; object deletion is best effort after the commit.
    expect((await profiles.removeAvatar(await ctx())).avatar_url).toBeNull();
    expect((await profiles.removeAvatar(await ctx())).avatar_url).toBeNull();
    const row=(await getPool().query('SELECT avatar_object_key,avatar_content_type,avatar_updated_at FROM public.profiles WHERE id=$1',[id])).rows[0];
    expect(row).toEqual({avatar_object_key:null,avatar_content_type:null,avatar_updated_at:null});
  });
  it('executes every catalogue query and hydrates normalized course aliases without fake columns',async()=>{
    for(const name of ['listCampuses','listSchools','listProgrammes','listCourses','listInstructors','listTerms','listResourceTypes','listOfferings','listTags'] as const){
      const output=await catalogue[name](await ctx(),{...empty,query:page});
      expect(output.items.some(item=>item.id===id)).toBe(true);
      const parsed=schemas[name].responses[200].safeParse(JSON.parse(JSON.stringify(output)));expect(parsed.success).toBe(true);
    }
    expect((await catalogue.listCourses(await ctx(),{...empty,query:{...page,q:'cs 101',programme_id:id}})).items).toHaveLength(1);
    const detail=await catalogue.getCourse(await ctx(),{...empty,params:{id}});expect(detail.aliases).toHaveLength(1);expect(detail.programmes).toHaveLength(1);
    expect((await auth.allowedDomains(await ctx())).domains).toEqual(['example.test']);
  });
  it('makes typed draft requests private, enforces staged review and commits audit reasons',async()=>{
    const draft=(await getPool().query('INSERT INTO public.resources(uploader_id) VALUES($1) RETURNING id',[id])).rows[0].id;
    const request=await catalogue.createCatalogueRequest(await ctx(),{...empty,body:{resource_id:draft,kind:'course',proposed_name:'Synthetic testing',details:'Synthetic details'}});
    expect(request.details).toBe('Synthetic details');
    await expect(catalogue.createCatalogueRequest(await ctx(),{...empty,body:{resource_id:draft,kind:'course',proposed_name:'Duplicate'}})).rejects.toHaveProperty('code','23505');
    expect((await catalogue.listMyCatalogueRequests(await ctx(),{...empty,query:{...page,resource_id:draft}})).items).toHaveLength(1);
    expect((await catalogue.listMyCatalogueRequests(await ctx(otherId),{...empty,query:{...page,resource_id:draft}})).items).toHaveLength(0);
    await expect(catalogue.reviewCatalogueRequest(await ctx(adminId),{...empty,params:{id:request.id},body:{decision:'pending_admin',reason:'Bypass denied'}})).rejects.toMatchObject({status:403});
    expect((await catalogue.catalogueQueue(await ctx(otherId),{...empty,query:page})).items[0]).toMatchObject({id:request.id,status:'pending_moderator'});
    const first=await catalogue.reviewCatalogueRequest(await ctx(otherId),{...empty,params:{id:request.id},body:{decision:'pending_admin',reason:'Moderator checked'}});expect(first.reviewed_by).toBe(otherId);
    const second=await catalogue.reviewCatalogueRequest(await ctx(adminId),{...empty,params:{id:request.id},body:{decision:'approved',reason:'Admin approved',resolved_id:id}});expect(second.status).toBe('approved');expect(second.resolved_course_id).toBe(id);
    // Decided requests stay listed for the administrator and the scoped moderator.
    for(const viewer of [adminId,otherId])expect((await catalogue.catalogueQueue(await ctx(viewer),{...empty,query:{...page,status:'approved'}})).items).toContainEqual(expect.objectContaining({id:request.id,status:'approved'}));
    const audit=await getPool().query('SELECT reason FROM public.audit_log WHERE entity_id=$1 ORDER BY created_at',[request.id]);expect(audit.rows.map(r=>r.reason)).toEqual(['Moderator checked','Admin approved']);
    const unchanged=await getPool().query('SELECT offering_id FROM public.resources WHERE id=$1',[draft]);expect(unchanged.rows[0].offering_id).toBeNull();
  });
  it('lets an administrator decide a request no moderator has handled',async()=>{
    const request=await catalogue.createCatalogueRequest(await ctx(),{...empty,body:{kind:'term',proposed_name:'Unattended request'}});
    expect((await catalogue.catalogueQueue(await ctx(adminId),{...empty,query:page})).items.map(item=>item.id)).toContain(request.id);
    await expect(catalogue.reviewCatalogueRequest(await ctx(otherId),{...empty,params:{id:request.id},body:{decision:'approved',reason:'Too early',resolved_id:id}})).rejects.toMatchObject({status:403});
    const approved=await catalogue.reviewCatalogueRequest(await ctx(adminId),{...empty,params:{id:request.id},body:{decision:'approved',reason:'Approved directly',resolved_id:id}});
    expect(approved).toMatchObject({status:'approved',reviewed_by:adminId,resolved_term_id:id});
  });
  it('lets a moderator send a request on but never reject one or handle their own',async()=>{
    const ask=async(who:string)=>(await catalogue.createCatalogueRequest(await ctx(who),{...empty,body:{kind:'instructor',proposed_name:`Synthetic moderator check ${who}`}})).id;
    const theirs=await ask(id),own=await ask(otherId);
    for(const [request,decision] of [[theirs,'rejected'],[own,'rejected'],[own,'pending_admin']] as const){
      await expect(catalogue.reviewCatalogueRequest(await ctx(otherId),{...empty,params:{id:request},body:{decision,reason:'Not allowed'}})).rejects.toMatchObject({status:403});
      // The database refuses it too, whatever the API does.
      await expect(getPool().query('SELECT app_private.review_catalogue_request($1,$2,$3,$4)',[otherId,request,decision,'Not allowed'])).rejects.toHaveProperty('code','42501');
    }
    expect((await catalogue.reviewCatalogueRequest(await ctx(otherId),{...empty,params:{id:theirs},body:{decision:'pending_admin'}})).status).toBe('pending_admin');
    for(const request of [theirs,own])expect((await catalogue.reviewCatalogueRequest(await ctx(adminId),{...empty,params:{id:request},body:{decision:'rejected',reason:'Administrator decided'}})).status).toBe('rejected');
  });
  it('adds the requested entry when an administrator approves it as new',async()=>{
    const ask=async(kind:'course'|'instructor'|'term'|'resource_type')=>(await catalogue.createCatalogueRequest(await ctx(),{...empty,body:{kind,proposed_name:`Synthetic new ${kind}`}})).id;
    const approve=async(requestId:string,new_entry:Record<string,unknown>,as=adminId)=>catalogue.reviewCatalogueRequest(await ctx(as),{...empty,params:{id:requestId},body:{decision:'approved',new_entry}});
    const instructor=await ask('instructor');
    await expect(approve(instructor,{name:'Synthetic new instructor'},otherId)).rejects.toMatchObject({status:403});
    const added=(await approve(instructor,{name:'Synthetic new instructor'})).resolved_instructor_id;
    const school=(await getPool().query('SELECT school_id FROM public.programmes WHERE id=(SELECT programme_id FROM public.catalogue_requests WHERE id=$1)',[instructor])).rows[0].school_id;
    expect((await catalogue.listInstructors(await ctx(),{...empty,query:{...page,school_id:school,q:'Synthetic new instructor'}})).items).toMatchObject([{id:added,school_ids:[school]}]);
    expect((await getPool().query('SELECT action,reason FROM public.audit_log WHERE entity_id=$1',[added])).rows).toEqual([{action:'created',reason:'Added from a catalogue request'}]);
    const course=await ask('course');
    await expect(approve(course,{name:'No code'})).rejects.toMatchObject({status:422});
    expect(await approve(course,{name:'Synthetic new course',code:'SYN-901'})).toMatchObject({status:'approved',resolved_course_id:expect.any(String)});
    // A course that already exists is refused and nothing is saved.
    const repeat=await ask('course');
    await expect(approve(repeat,{name:'Again',code:'syn 901'})).rejects.toHaveProperty('code','23505');
    expect((await getPool().query('SELECT status FROM public.catalogue_requests WHERE id=$1',[repeat])).rows[0].status).toBe('pending_moderator');
    expect((await approve(await ask('term'),{season:'Winter',year:2031})).resolved_term_id).toBeTruthy();
    expect((await approve(await ask('resource_type'),{name:'Synthetic new type'})).resolved_resource_type_id).toBeTruthy();
  });
  it('resolves all remaining request kinds and validates active linked entities',async()=>{
    for(const kind of ['instructor','term','resource_type'] as const){
      const request=await catalogue.createCatalogueRequest(await ctx(),{...empty,body:{kind,proposed_name:'Synthetic choice'}});
      await catalogue.reviewCatalogueRequest(await ctx(otherId),{...empty,params:{id:request.id},body:{decision:'pending_admin',reason:'Checked'}});
      const approved=await catalogue.reviewCatalogueRequest(await ctx(adminId),{...empty,params:{id:request.id},body:{decision:'approved',reason:'Approved',resolved_id:id}});
      expect(approved.status).toBe('approved');
    }
  });
  it('rolls back invalid hierarchy and keeps suspended support usable while normal reads are denied',async()=>{
    const before=await profiles.getMyProfile(await ctx());
    await expect(profiles.upsertMyProfile(await ctx(),{...empty,body:{display_name:'Must roll back',programme_id:otherId,show_section:false,show_residence:false}})).rejects.toMatchObject({status:422});
    expect((await profiles.getMyProfile(await ctx())).display_name).toBe(before.display_name);
    await getPool().query("UPDATE public.profiles SET suspended_at=now(),suspension_reason='Synthetic test' WHERE id=$1",[id]);
    const appeal=await support.createSupport(await ctx(),{...empty,body:{category:'account_issue',reason:'Synthetic appeal'}});expect(appeal.user_id).toBe(id);
    expect((await support.listMySupport(await ctx(),{...empty,query:page})).items).toHaveLength(1);
    await expect(catalogue.listCourses(await ctx(),{...empty,query:page})).rejects.toMatchObject({code:'account_suspended'});
    await getPool().query('UPDATE public.profiles SET suspended_at=NULL,suspension_reason=NULL WHERE id=$1',[id]);
    expect((await resources.listUserResources(await ctx(),{...empty,params:{id},query:page})).items).toEqual([]);
  });
});
