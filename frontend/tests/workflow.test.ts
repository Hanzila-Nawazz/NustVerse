import { describe,it,expect,vi } from 'vitest';
import { operations as profiles } from '@/lib/domain/profiles';
import { operations as catalogue } from '@/lib/domain/catalogue';
import { operations as auth } from '@/lib/domain/auth';
import { operations as support } from '@/lib/domain/support';
import { operations as resources } from '@/lib/domain/resources';
import { operations as operational } from '@/lib/domain/operations';
import { actorTx } from '@/lib/domain/context';
import { actor,context,makeDeps,id,otherId,time,ownProfile,session } from './helpers';
import { AppError } from '@/lib/errors';
import { registerSchema,verifyEmailSchema } from '@/lib/validation';
import type { Actor } from '@/lib/auth';
const noInput={params:{},query:{},body:undefined};
const page={page:1,per_page:2};
describe('Auth domain orchestration',()=>{
  it('checks domains before signup and hides resend enumeration',async()=>{
    const deps=makeDeps(sql=>sql.includes('is_allowed_registration_email')?[{allowed:false}]:[{domain:'example.test'}]);
    expect(await auth.allowedDomains(context(deps))).toEqual({domains:['example.test']});
    await expect(auth.register(context(deps),{...noInput,body:{email:'a@bad.test'}})).rejects.toMatchObject({status:422});
    expect(await auth.resendVerification(context(deps),{...noInput,body:{email:'a@bad.test'}})).toEqual({verification_required:true,email:'a@bad.test'});
    await vi.mocked(deps.afterResponse).mock.calls[0][0]();
    expect(deps.auth.resend).not.toHaveBeenCalled();
    await expect(auth.beforeUserCreated(context(deps),{...noInput,body:{user:{id,email:'a@bad.test'}}})).rejects.toMatchObject({status:403});
    const good=makeDeps(()=>[{allowed:true}]);
    expect(await auth.register(context(good),{...noInput,body:{email:'a@example.test'}})).toEqual({verification_required:true,email:'a@example.test'});
    expect(await auth.beforeUserCreated(context(good),{...noInput,body:{user:{id,email:'a@example.test'}}})).toEqual({});
    await auth.resendVerification(context(good),{...noInput,body:{email:'a@example.test'}});
    expect(good.auth.resend).not.toHaveBeenCalled();
    await vi.mocked(good.afterResponse).mock.calls[0][0]();
    expect(good.auth.resend).toHaveBeenCalled();
  });
  it('passes session tokens only to stateless Auth boundary',async()=>{
    const ctx=context(makeDeps(()=>[{current:true}]));ctx.accessToken='caller';
    await auth.login(ctx,{...noInput,body:{email:'a@example.test',password:'synthetic1'}});
    await auth.refreshSession(ctx,{...noInput,body:{refresh_token:'synthetic'}});
    await auth.verifyEmail(ctx,{...noInput,body:{token_hash:'synthetic',type:'signup',password:'chosen123'}});
    await auth.logout(ctx);expect(ctx.deps.auth.logout).toHaveBeenCalledWith('caller');
    await expect(auth.logout(context())).rejects.toMatchObject({status:401});
  });
  it('returns acceptance before recovery delivery and logs a sanitized failure',async()=>{
    const deps=makeDeps();
    vi.mocked(deps.auth.requestPasswordReset).mockRejectedValue(new AppError(429,'rate_limited',{secret:'private'}));
    const log=vi.spyOn(console,'error').mockImplementation(()=>{});
    try {
      expect(await auth.requestPasswordReset(context(deps),{...noInput,body:{email:'a@example.test'}})).toEqual({accepted:true,email:'a@example.test'});
      expect(deps.auth.requestPasswordReset).not.toHaveBeenCalled();
      await vi.mocked(deps.afterResponse).mock.calls[0][0]();
      expect(deps.auth.requestPasswordReset).toHaveBeenCalledWith('a@example.test');
      expect(log).toHaveBeenCalledWith('Auth email delivery failed', {operation:'requestPasswordReset',request_id:expect.any(String),code:'rate_limited'});
    } finally { log.mockRestore(); }
  });
  it('rejects stale signup proofs and only changes a password after successful recovery verification',async()=>{
    const deps=makeDeps(()=>[{current:false}]);
    const ctx=context(deps);
    await expect(auth.verifyEmail(ctx,{...noInput,body:{token_hash:'proof',type:'signup',password:'chosen123'}})).rejects.toMatchObject({status:401});
    expect(deps.auth.verifyEmail).not.toHaveBeenCalled();
    const input={...noInput,body:{token_hash:'proof',type:'recovery' as const,password:'updated123'}};
    vi.mocked(deps.auth.verifyEmail).mockRejectedValueOnce(new AppError(401,'unauthorized'));
    await expect(auth.verifyEmail(ctx,input)).rejects.toMatchObject({status:401});
    expect(deps.auth.changePassword).not.toHaveBeenCalled();
    const result=await auth.verifyEmail(ctx,input);
    expect(deps.auth.verifyEmail).toHaveBeenLastCalledWith({token_hash:'proof',type:'recovery'});
    expect(result).toHaveProperty('access_token');
    expect(deps.auth.changePassword).toHaveBeenCalledWith(session.access_token,{password:'updated123'});
  });
  it('sets the password chosen on the sign-up link, replacing any earlier one',async()=>{
    const deps=makeDeps(()=>[{current:true}]);
    await auth.verifyEmail(context(deps),{...noInput,body:{token_hash:'proof',type:'signup',password:'chosen123'}});
    expect(deps.auth.changePassword).toHaveBeenCalledExactlyOnceWith(session.access_token,{password:'chosen123'});
    expect(verifyEmailSchema.body.safeParse({token_hash:'proof',type:'signup'}).success).toBe(false);
    expect(registerSchema.body.safeParse({email:'a@example.test',password:'planted123'}).success).toBe(false);
  });
  it.each(['signup','recovery'] as const)('keeps the session of a used %s link when Auth refuses the password',async type=>{
    const deps=makeDeps(()=>[{current:true}]),ctx=context(deps);
    const input={...noInput,body:{token_hash:'proof',type,password:'chosen123'}};
    vi.mocked(deps.auth.changePassword).mockRejectedValueOnce(new AppError(422,'password_weak'));
    expect(await auth.verifyEmail(ctx,input)).toMatchObject({access_token:session.access_token,password_refused:'password_weak'});
    vi.mocked(deps.auth.changePassword).mockRejectedValueOnce(new AppError(503,'dependency_unavailable'));
    await expect(auth.verifyEmail(ctx,input)).rejects.toMatchObject({status:503});
    expect(await auth.verifyEmail(ctx,input)).not.toHaveProperty('password_refused');
  });
  it('validates the new address before calling Auth and uses only the caller JWT for account changes',async()=>{
    const ctx=context();ctx.accessToken=session.access_token;
    const change={...noInput,body:{email:'new@example.test'}};
    vi.mocked(ctx.deps.db.query).mockRejectedValueOnce({code:'23514',constraint:'auth_email_change_allowed_domain'});
    await expect(auth.requestEmailChange(ctx,change)).rejects.toMatchObject({constraint:'auth_email_change_allowed_domain'});
    expect(ctx.deps.auth.requestEmailChange).not.toHaveBeenCalled();
    expect(await auth.requestEmailChange(ctx,change)).toEqual({verification_required:true});
    expect(ctx.deps.db.query).toHaveBeenCalledWith('SELECT app_private.assert_email_change($1,$2)',[ctx.actor!.id,'new@example.test']);
    expect(ctx.deps.auth.requestEmailChange).toHaveBeenCalledWith(session.access_token,'new@example.test');
    await auth.requestReauthentication(ctx);
    expect(ctx.deps.auth.requestReauthentication).toHaveBeenCalledWith(session.access_token);
    await auth.changePassword(ctx,{...noInput,body:{password:'updated123',nonce:'012345'}});
    expect(ctx.deps.auth.changePassword).toHaveBeenCalledWith(session.access_token,{password:'updated123',nonce:'012345'});
  });
});
describe('profile privacy and state',()=>{
  it('reads absent-profile onboarding state without inserting a row',async()=>{
    const who={...actor,hasProfile:false,complete:false,roles:[]};
    const deps=makeDeps(sql=>sql.includes('u.email,')?[{id,email:'a@example.test',display_name:'',show_section:false,show_residence:false,batch_self_changes:0}]:[],who);
    const dto=await profiles.getMyProfile(context(deps,who));
    expect(dto.has_profile).toBe(false);expect(dto.roles).toEqual([]);
    expect(vi.mocked(deps.db.query).mock.calls.some(([sql])=>sql.includes('INSERT'))).toBe(false);
  });
  it('serializes initial completion and preserves nullable patch semantics',async()=>{
    let exists=false;let admissionYear=2026;
    const deps=makeDeps((sql,values)=>{
      if(sql.startsWith('SELECT programme_id'))return exists?[{programme_id:id,admission_year:admissionYear}]:[];
      if(sql.includes('WHERE g.id=$1'))return [{id}];
      if(sql.startsWith('INSERT INTO public.profiles')){exists=true;admissionYear=values[3] as number;return [];}
      if(sql.includes('u.email,'))return [{...ownProfile,programme_id:id,admission_year:admissionYear,section:null,residence:null}];
      return [];
    });
    const body={display_name:'Student',programme_id:id,admission_year:2026,show_section:false,show_residence:false};
    expect((await profiles.upsertMyProfile(context(deps),{...noInput,body})).admission_year).toBe(2026);
    expect(deps.invalidateActor).toHaveBeenCalledWith(id);
    await profiles.upsertMyProfile(context(deps),{...noInput,body:{...body,section:null}});
    const write=vi.mocked(deps.db.query).mock.calls.filter(([sql])=>sql.startsWith('INSERT')).at(-1)!;
    expect(write[1]?.slice(-2)).toEqual([true,false]);
    await expect(profiles.upsertMyProfile(context(deps),{...noInput,body:{...body,admission_year:2025}})).rejects.toMatchObject({status:409});
  });
  it('denies inactive/missing hierarchy and read-only bypass of batch helper',async()=>{
    const body={display_name:'Student',show_section:false,show_residence:false};
    await expect(profiles.upsertMyProfile(context(),{...noInput,body})).rejects.toMatchObject({status:422});
    await expect(profiles.upsertMyProfile(context(),{...noInput,body:{...body,programme_id:id,admission_year:2026}})).rejects.toMatchObject({code:'inactive_programme'});
    const deps=makeDeps(sql=>sql.includes('u.email,')?[ownProfile]:[]);
    await profiles.changeOwnBatch(context(deps),{...noInput,body:{admission_year:2025}});
    expect(vi.mocked(deps.db.query).mock.calls.some(([sql,values])=>sql.includes('change_own_batch')&&values?.[1]===2025)).toBe(true);
  });
  it('uses privacy view and published-only aggregates for public profiles',async()=>{
    const deps=makeDeps(sql=>sql.includes('FROM public.profile_directory d')?[{id,display_name:'Student',section:null,published_resource_count:2,helpful_vote_total:3}]:[]);
    const dto=await profiles.getPublicProfile(context(deps),{...noInput,params:{id}});
    expect(dto).not.toHaveProperty('email');expect(dto).not.toHaveProperty('section');
    await expect(profiles.getPublicProfile(context(),{...noInput,params:{id}})).rejects.toMatchObject({status:404});
  });
  it('reauthorizes fresh DB state inside writes rather than trusting request snapshot',async()=>{
    const deps=makeDeps(()=>[],{...actor,suspended:true});
    await expect(profiles.changeOwnBatch(context(deps),{...noInput,body:{admission_year:2025}})).rejects.toMatchObject({code:'account_suspended'});
    await expect(actorTx({...context(),actor:undefined},'Student',true,async()=>{})).rejects.toMatchObject({status:401});
  });
});
describe('catalogue filters and two-stage review',()=>{
  it.each(['listCampuses','listSchools','listProgrammes','listCourses','listInstructors','listTerms','listResourceTypes','listOfferings','listTags'] as const)('%s uses bounded stable pagination and parameterized values',async name=>{
    const deps=makeDeps(sql=>sql.includes('ORDER BY')?[{id},{id:otherId},{id:'33333333-3333-4333-8333-333333333333'}]:[]);
    const result=await catalogue[name](context(deps),{...noInput,query:page});
    expect(result.items).toHaveLength(2);expect(result.pagination.has_more).toBe(true);
    const query=vi.mocked(deps.db.query).mock.calls.at(-1)!;expect(query[0]).toMatch(/LIMIT \$\d+ OFFSET \$\d+/);expect(query[1]?.slice(-2)).toEqual([3,0]);
  });
  it('forbids inactive reads for nonadmins and searches normalized codes/aliases without SQL interpolation',async()=>{
    await expect(catalogue.listCourses(context(),{...noInput,query:{...page,include_inactive:true}})).rejects.toMatchObject({status:403});
    const admin:Actor={...actor,roles:['student','administrator']};const deps=makeDeps(()=>[],admin);
    await catalogue.listCourses(context(deps,admin),{...noInput,query:{...page,include_inactive:true,q:"CS-101' OR true"}});
    const query=vi.mocked(deps.db.query).mock.calls.at(-1)!;expect(query[0]).not.toContain("CS-101'");expect(query[0]).toContain('public.course_aliases');expect(query[1]?.[0]).toBe(false);
  });
  it('hydrates course relationships in one transaction without semester grouping',async()=>{
    const deps=makeDeps(sql=>sql.includes('FROM public.courses c')?[{id,code:'CS101'}]:sql.includes('public.course_aliases')?[{id,alias:'CS 101'}]:[{id,name:'Programme'}]);
    const result=await catalogue.getCourse(context(deps),{...noInput,params:{id}});expect(result.aliases).toHaveLength(1);expect(result.programmes).toHaveLength(1);
    await expect(catalogue.getCourse(context(),{...noInput,params:{id}})).rejects.toMatchObject({status:404});
  });
  it('creates owned draft choices through the helper and independent requests through current programme',async()=>{
    const deps=makeDeps(sql=>sql.includes('request_contribution_option')||sql.startsWith('INSERT')||sql.startsWith('SELECT id FROM public.resources')?[{id}]:sql.includes('q.requester_id')?[{id,requester_id:actor.id}]:[]);
    await catalogue.createCatalogueRequest(context(deps),{...noInput,body:{resource_id:id,kind:'course',proposed_name:'Testing',details:'Details'}});
    expect(vi.mocked(deps.db.query).mock.calls.some(([sql])=>sql.startsWith('UPDATE public.catalogue_requests'))).toBe(true);
    await catalogue.createCatalogueRequest(context(deps),{...noInput,body:{kind:'term',proposed_name:'Fall 2026'}});
    await expect(catalogue.createCatalogueRequest(context(),{...noInput,body:{resource_id:id,kind:'course',proposed_name:'Testing'}})).rejects.toMatchObject({status:404});
  });
  it('keeps own requests private and scopes queue stages independently of administrator role',async()=>{
    const who:Actor={...actor,roles:['student','moderator'],scopes:[{programme_id:id,programme_name:'Programme',admission_year:2026,assigned_at:time}]};
    const deps=makeDeps(()=>[],who);
    await catalogue.listMyCatalogueRequests(context(deps,who),{...noInput,query:{...page,resource_id:otherId}});
    expect(vi.mocked(deps.db.query).mock.calls.at(-1)?.[1]?.slice(0,2)).toEqual([id,otherId]);
    await catalogue.catalogueQueue(context(deps,who),{...noInput,query:page});
    expect(vi.mocked(deps.db.query).mock.calls.at(-1)?.[1]?.slice(0,3)).toEqual([id,false,true]);
  });
  it('enforces both review stages, typed active resolution and stored reviewer reason',async()=>{
    let status='pending_moderator';let resolved=false;let reason='';
    const who:Actor={...actor,roles:['student','moderator','administrator'],scopes:[{programme_id:id,programme_name:'Programme',admission_year:2026,assigned_at:time}]};
    const deps=makeDeps((sql,values)=>{
      if(sql.startsWith('SELECT id,kind,programme_id,status'))return [{id,kind:'course',programme_id:id,status,requester_id:otherId}];
      if(sql.includes('FROM public.courses c'))return resolved?[{id}]:[];
      if(sql.includes('review_catalogue_request')){status=values[2] as string;reason=values[3] as string;return [];}
      if(sql.includes('q.requester_id'))return [{id,status,review_reason:reason}];return [];
    },who);
    const ctx=context(deps,who);
    expect((await catalogue.reviewCatalogueRequest(ctx,{...noInput,params:{id},body:{decision:'pending_admin',reason:'Scope checked'}})).status).toBe('pending_admin');
    await expect(catalogue.reviewCatalogueRequest(ctx,{...noInput,params:{id},body:{decision:'approved',resolved_id:id,reason:'Approved'}})).rejects.toMatchObject({code:'invalid_catalogue_resolution'});
    resolved=true;
    expect((await catalogue.reviewCatalogueRequest(ctx,{...noInput,params:{id},body:{decision:'approved',resolved_id:id,reason:'Approved'}})).review_reason).toBe('Approved');
    await expect(catalogue.reviewCatalogueRequest(ctx,{...noInput,params:{id},body:{decision:'approved',resolved_id:id,reason:'Again'}})).rejects.toMatchObject({status:403});
    const admin={...who,roles:['student','administrator'] as Actor['roles'],scopes:[]};
    status='pending_moderator';const adminDeps=makeDeps(sql=>sql.startsWith('SELECT id,kind')||sql.includes('q.requester_id')?[{id,kind:'course',programme_id:id,status,requester_id:otherId}]:[],admin);
    await expect(catalogue.reviewCatalogueRequest(context(adminDeps,admin),{...noInput,params:{id},body:{decision:'pending_admin',reason:'Bypass'}})).rejects.toMatchObject({status:403});
    // An administrator without any scope can still decide a first-stage request.
    await expect(catalogue.reviewCatalogueRequest(context(adminDeps,admin),{...noInput,params:{id},body:{decision:'rejected',reason:'Duplicate'}})).resolves.toBeDefined();
    const moderator={...who,roles:['student','moderator'] as Actor['roles']};
    await expect(catalogue.reviewCatalogueRequest(context(makeDeps(sql=>sql.startsWith('SELECT id,kind')?[{id,kind:'course',programme_id:id,status,requester_id:otherId}]:[],moderator),moderator),{...noInput,params:{id},body:{decision:'approved',resolved_id:id,reason:'Skip'}})).rejects.toMatchObject({status:403});
  });
  it('leaves the final decision on catalogue requests to administrators',async()=>{
    const moderator:Actor={...actor,roles:['student','moderator'],scopes:[{programme_id:id,programme_name:'Programme',admission_year:2026,assigned_at:time}]};
    const review=(requester_id:string,decision:'pending_admin'|'rejected')=>catalogue.reviewCatalogueRequest(context(makeDeps(sql=>sql.startsWith('SELECT id,kind')||sql.includes('q.requester_id')?[{id,kind:'instructor',programme_id:id,status:'pending_moderator',requester_id}]:[],moderator),moderator),{...noInput,params:{id},body:{decision,reason:'Checked'}});
    await expect(review(otherId,'pending_admin')).resolves.toBeDefined();
    await expect(review(otherId,'rejected')).rejects.toMatchObject({status:403});
    await expect(review(moderator.id,'pending_admin')).rejects.toMatchObject({status:403});
  });
  it('returns private not-found for nonexistent requests',async()=>{
    const admin={...actor,roles:['student','administrator'] as Actor['roles']};
    await expect(catalogue.reviewCatalogueRequest(context(makeDeps(()=>[],admin),admin),{...noInput,params:{id},body:{decision:'rejected',reason:'No'}})).rejects.toMatchObject({status:404});
  });
});
describe('support, contribution history and process health',()=>{
  it('accepts verified suspended appeals, uses current actor and lists only owned requests',async()=>{
    const suspended={...actor,suspended:true};const deps=makeDeps(()=>[{id,user_id:actor.id}],suspended);const ctx=context(deps,suspended);
    expect((await support.createSupport(ctx,{...noInput,body:{category:'account_issue',reason:'Please review'}})).user_id).toBe(id);
    await support.listMySupport(ctx,{...noInput,query:page});
    expect(vi.mocked(deps.db.query).mock.calls.at(-1)?.[1]?.[0]).toBe(id);
  });
  it('lists only published uploader contributions and provides process-only health',async()=>{
    const deps=makeDeps(()=>[]);await resources.listUserResources(context(deps),{...noInput,params:{id:otherId},query:page});
    expect(vi.mocked(deps.db.query).mock.calls.at(-1)?.[0]).toContain("r.status='published'");
    expect(await operational.healthz()).toEqual({status:'ok'});
    expect((await operational.openapi()).openapi).toBe('3.1.0');
    const response=await operational.swagger();expect(response.headers.get('content-security-policy')).toContain('frame-ancestors');
  });
});
