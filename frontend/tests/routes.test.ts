/// <reference types="vite/client" />
import { describe,it,expect,vi } from 'vitest';
import { NextRequest } from 'next/server';
import { apiRoute,methodNotAllowed,rateIdentity } from '@/lib/http';
import { schemas,type OperationId } from '@/lib/validation';
import { endpoints,matchEndpoint } from '@/lib/endpoint-manifest';
import { middleware } from '@/middleware';
import { AppError } from '@/lib/errors';
import { id,otherId,time,actor,config,makeDeps,ownProfile,session } from './helpers';
import { featureOutputs,featureBodies } from './feature-fixtures';
const base={id,created_at:time,is_active:true};
const campus={...base,code:'TEST',name:'Test',city:'Test'};
const school={...base,campus_id:id,name:'Test',abbreviation:'TEST'};
const programme={...base,school_id:id,name:'Test',duration_years:4};
const course={...base,school_id:id,code:'CS-101',normalized_code:'CS101',title:'Testing'};
const setting={id,key:"uploads.daily_limit",value_type:"integer",value:15,default_value:15,description:"Submission quota",updated_at:time};
const request={id,created_at:time,requester_id:id,programme_id:id,kind:'course',proposed_name:'Testing',status:'pending_moderator'};
function sample(operationId: OperationId): unknown {
  if (operationId === 'startAzureOAuth') return { authorize_url: 'https://auth.example.test/auth/v1/authorize?provider=azure' };
  if (operationId === 'finishAzureOAuth') return session;
  if(Object.hasOwn(featureOutputs,operationId))return featureOutputs[operationId];
  const item=({listCampuses:campus,listSchools:school,listProgrammes:programme,listCourses:course,listInstructors:{...base,name:'Test'},listTerms:{id,created_at:time,season:'Fall',year:2026},listResourceTypes:{...base,name:'Notes'},listOfferings:{id,created_at:time,course_id:id,course_code:'CS101',course_title:'Testing'},listTags:{...base,name:'test'},listMyCatalogueRequests:request,catalogueQueue:request,listUserResources:{id,status:'published',updated_at:time},listMySupport:{id,user_id:id,category:'other',reason:'Help',status:'pending',created_at:time}} as Record<string,unknown>)[operationId];
  if(item) return {items:[item],pagination:{page:1,per_page:20,has_more:false}};
  return ({listSettings:{items:[setting]},patchSetting:setting,updateTerm:{id,year:2026,season:'Fall',created_at:time},updateOffering:{id,course_id:id,course_code:'CS101',course_title:'Testing',created_at:time},allowedDomains:{domains:['example.test']},register:{verification_required:true,email:'a@example.test'},login:session,refreshSession:session,logout:undefined,verifyEmail:session,resendVerification:{verification_required:true,email:'a@example.test'},requestPasswordReset:{accepted:true,email:'a@example.test'},requestEmailChange:{verification_required:true},requestReauthentication:{verification_required:true},beforeUserCreated:{},getMyProfile:ownProfile,upsertMyProfile:ownProfile,changeOwnBatch:ownProfile,getPublicProfile:{id,display_name:'Student',published_resource_count:0,helpful_vote_total:0,avatar_url:'http://127.0.0.1:9000/resources/signed-avatar'},createAvatarUploadURL:{upload_key:`${id}/${otherId}`,upload:{url:'http://127.0.0.1:9000/quarantine/signed',method:'PUT',headers:{'Content-Length':'1024','Content-Type':'image/png'},expires_at:time},expires_at:time},setAvatar:{...ownProfile,avatar_url:'http://127.0.0.1:9000/resources/signed-avatar'},removeAvatar:ownProfile,createSupport:{id,user_id:id,category:'other',reason:'Help',status:'pending',created_at:time},getCourse:{...course,aliases:[],programmes:[]},createCatalogueRequest:request,reviewCatalogueRequest:request,healthz:{status:'ok'},readyz:{status:'ready'},openapi:{openapi:'3.1.0'},swagger:'<html></html>'} as Record<string,unknown>)[operationId];
}
function body(operationId: OperationId): unknown {
  if (operationId === 'startAzureOAuth') return { redirect_origin: 'http://127.0.0.1:3001', code_challenge: 'A'.repeat(43) };
  if (operationId === 'finishAzureOAuth') return { code: 'synthetic-oauth-code', code_verifier: 'a'.repeat(43) };
  if(Object.hasOwn(featureBodies,operationId))return featureBodies[operationId];
  return ({patchSetting:{value:15,reason:'Test'},updateTerm:{year:2026,reason:'Test'},updateOffering:{term_id:null,reason:'Test'},register:{email:'a@example.test',password:'abcdef12'},login:{email:'a@example.test',password:'abcdef12'},refreshSession:{refresh_token:'test'},verifyEmail:{token_hash:'hash',type:'signup'},resendVerification:{email:'a@example.test'},requestPasswordReset:{email:'a@example.test'},requestEmailChange:{email:'new@example.test'},changePassword:{password:'updated123'},beforeUserCreated:{user:{id:otherId,email:'a@example.test'}},createAvatarUploadURL:{content_type:'image/png',byte_size:1024},setAvatar:{upload_key:`${id}/${otherId}`},upsertMyProfile:{display_name:'Student',programme_id:id,admission_year:2026,show_section:false,show_residence:false},changeOwnBatch:{admission_year:2025},createSupport:{category:'other',reason:'Help'},createCatalogueRequest:{kind:'course',proposed_name:'Testing'},reviewCatalogueRequest:{decision:'pending_admin',reason:'Reviewed'}} as Record<string,unknown>)[operationId];
}
const context={params:Promise.resolve({})};
describe('HTTP boundary', () => {
  it('trims operational CORS origin lists without requiring service secrets',async()=>{
    vi.stubEnv('CORS_ALLOWED_ORIGINS','https://one.example.test, https://two.example.test');
    try {
      const handler=apiRoute('healthz','Public',schemas.healthz,async()=>({status:'ok'}));
      const response=await handler(new NextRequest('http://local/api/v1/healthz',{headers:{origin:'https://two.example.test'}}),context);
      expect(response.status).toBe(200);expect(response.headers.get('access-control-allow-origin')).toBe('https://two.example.test');
    } finally {vi.unstubAllEnvs();}
  });

  it.each([
    ['allowedDomains','GET','/api/v1/auth/allowed-domains',120,'public'],
    ['register','POST','/api/v1/auth/register',10,'auth'],
  ] as const)('uses the documented rate bucket for %s',async(operationId,method,path,limit,bucket)=>{
    const deps=makeDeps();
    const rateLimit=vi.fn(async()=>{});deps.rateLimit=rateLimit;
    const payload=body(operationId);
    const handler=apiRoute(operationId,'Public',schemas[operationId],async()=>sample(operationId),deps);
    const response=await handler(new NextRequest(`http://local${path}`,{method,...(payload?{headers:{'content-type':'application/json'},body:JSON.stringify(payload)}:{})}),context);
    expect(response.status).toBe(operationId==='register'?202:200);
    expect(rateLimit).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^${bucket}:`)),limit,60);
  });

  it('returns signed policy denials using the GoTrue hook transport envelope',async()=>{
    const deps=makeDeps();deps.config=()=>({...config(),API_PRIVATE_ROUTES_ENABLED:true});
    deps.auth.verifyAuthHook=vi.fn(()=>({user:{id,email:'student@outside.test'}}));
    const handler=apiRoute('beforeUserCreated','Hook',schemas.beforeUserCreated,async()=>{throw new AppError(403,'email_domain_not_allowed');},deps);
    const response=await handler(new NextRequest('http://private/api/v1/auth/hooks/before-user-created',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}),context);
    expect(response.status).toBe(200);expect((await response.json()).error.http_code).toBe(403);
  });

  it('normalizes missing framework params on a static route',async()=>{
    const handler=apiRoute('healthz','Public',schemas.healthz,async()=>({status:'ok'}));
    const response=await handler(new NextRequest('http://local/api/v1/healthz'),{params:undefined} as unknown as Parameters<typeof handler>[1]);
    expect(response.status).toBe(200);
  });
  it.each(endpoints)('$operationId validates, serializes and uses documented status', async endpoint => {
    const deps=makeDeps();deps.config=()=>({...config(),API_PRIVATE_ROUTES_ENABLED:true});
    deps.authenticate=vi.fn(async()=>({...actor,roles:['student','administrator','moderator'] as typeof actor.roles,scopes:[{programme_id:id,programme_name:'Testing',admission_year:2026,assigned_at:time}]}));
    deps.auth.verifyAuthHook=vi.fn(()=>({user:{id:otherId,email:'a@example.test'}}));
    const operation=vi.fn(async()=>sample(endpoint.operationId));
    const handler=apiRoute(endpoint.operationId,endpoint.guard,schemas[endpoint.operationId],operation,deps);
    const payload=body(endpoint.operationId);
    const request=new NextRequest(`http://localhost${endpoint.path.replace(/\{(\w+)\}/g,(_m,key)=>key==='role'?'moderator':key==='code'?'study-lead':key==='key'?setting.key:id)+(endpoint.operationId==='suggestions'?'?q=te':'')}`,{method:endpoint.method,headers:{authorization:'Bearer synthetic',...(payload?{'content-type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{})});
    const response=await handler(request,{params:Promise.resolve(Object.fromEntries([...endpoint.path.matchAll(/\{(\w+)\}/g)].map(m=>[m[1],m[1]==='role'?'moderator':m[1]==='code'?'study-lead':m[1]==='key'?setting.key:id])))});
    expect(response.status).toBe(endpoint.status);
    expect(operation).toHaveBeenCalledOnce();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-request-id')).toBeTruthy();
    if(endpoint.status!==204) expect((await response.json())).toEqual(sample(endpoint.operationId));
    else expect(await response.text()).toBe('');
  });
  it.each([
    [{...actor,emailVerified:false},'Student',403,'email_not_verified'],
    [{...actor,suspended:true},'Verified',403,'account_suspended'],
    [{...actor,complete:false},'Student',403,'profile_incomplete'],
    [actor,'Admin',403,'forbidden'],
    [actor,'Reviewer',403,'forbidden'],
  ] as const)('rejects fresh guard state %#',async(who,guard,status,code)=>{
    const handler=apiRoute('listCourses',guard,schemas.listCourses,async()=>[],makeDeps(()=>[],who));
    const response=await handler(new NextRequest('http://localhost/api/v1/catalogue/courses'),context);
    expect(response.status).toBe(status);expect((await response.json()).error.code).toBe(code);
  });
  it('maps auth/dependency failures without leaking credentials',async()=>{
    const deps=makeDeps();deps.authenticate=vi.fn(async()=>{throw new AppError(401,'unauthorized');});
    const handler=apiRoute('listCourses','Student',schemas.listCourses,async()=>[],deps);
    expect((await handler(new NextRequest('http://localhost/api/v1/catalogue/courses'),context)).status).toBe(401);
    const h=apiRoute('allowedDomains','Public',schemas.allowedDomains,async()=>{throw new Error('postgres://secret');},deps);
    const response=await h(new NextRequest('http://localhost/api/v1/auth/allowed-domains'),context);
    expect(response.status).toBe(500);expect(await response.text()).not.toContain('postgres');
  });
  it.each([
    ['{"email":',{'content-type':'application/json'},400],
    ['{}',{'content-type':'text/plain'},415],
    ['{"email":"a@example.test","password":"abcdefgh"}',{'content-type':'application/json'},422],
    ['{}',{'content-type':'application/json','content-length':'65537'},413],
  ])('rejects malformed/invalid/oversized request %#',async(payload,headers,status)=>{
    const handler=apiRoute('register','Public',schemas.register,vi.fn(),makeDeps());
    const response=await handler(new NextRequest('http://localhost/api/v1/auth/register',{method:'POST',headers,body:payload}),context);
    expect(response.status).toBe(status);
  });
  it('caps chunked bodies and rejects GET bodies, duplicate query keys and bad UUIDs',async()=>{
    const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(40000));c.enqueue(new Uint8Array(40000));c.close();}});
    const request=new NextRequest('http://localhost/api/v1/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:stream,duplex:'half'} as ConstructorParameters<typeof NextRequest>[1]);
    expect((await apiRoute('register','Public',schemas.register,vi.fn(),makeDeps())(request,context)).status).toBe(413);
    const h=apiRoute('listCourses','Student',schemas.listCourses,vi.fn(),makeDeps());
    expect((await h(new NextRequest('http://localhost/api/v1/catalogue/courses?page=1&page=2'),context)).status).toBe(400);
    const detail=apiRoute('getCourse','Student',schemas.getCourse,vi.fn(),makeDeps());
    expect((await detail(new NextRequest('http://localhost/api/v1/catalogue/courses/bad'),{params:Promise.resolve({id:'bad'})})).status).toBe(400);
  });
  it('fails closed on private hook and uses provider error envelopes',async()=>{
    const handler=apiRoute('beforeUserCreated','Hook',schemas.beforeUserCreated,vi.fn(),makeDeps());
    const response=await handler(new NextRequest('http://localhost/api/v1/auth/hooks/before-user-created',{method:'POST'}),context);
    expect(response.status).toBe(404);expect((await response.json()).error.http_code).toBe(404);
  });
  it('rejects unknown query keys, output type errors and enforces abort before work',async()=>{
    const h=apiRoute('allowedDomains','Public',schemas.allowedDomains,async()=>({domains:'wrong'}),makeDeps());
    expect((await h(new NextRequest('http://localhost/api/v1/auth/allowed-domains'),context)).status).toBe(500);
    const controller=new AbortController();controller.abort();
    expect((await h(new NextRequest('http://localhost/api/v1/auth/allowed-domains',{signal:controller.signal}),context)).status).toBe(503);
    expect((await h(new NextRequest('http://localhost/api/v1/auth/allowed-domains?actor_id=evil'),context)).status).toBe(400);
  });
  it('requires a trusted ingress secret before using client IP',()=>{
    const c={...config(),TRUSTED_PROXY_SECRET:'synthetic-ingress-secret-at-least-32'};
    expect(rateIdentity(new Request('http://local',{headers:{'x-real-ip':'1.2.3.4','x-forwarded-for':'9.8.7.6'}}),c)).toBe('direct');
    expect(rateIdentity(new Request('http://local',{headers:{'x-real-ip':'1.2.3.4','x-nustverse-proxy-secret':c.TRUSTED_PROXY_SECRET}}),c)).not.toBe('direct');
  });
  it('allows exact CORS origins and preserves CORS on errors',async()=>{
    const h=apiRoute('allowedDomains','Public',schemas.allowedDomains,async()=>({domains:[]}),makeDeps());
    const good=await h(new NextRequest('http://localhost/api/v1/auth/allowed-domains',{headers:{origin:'http://127.0.0.1:3001'}}),context);
    expect(good.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:3001');
    expect((await h(new NextRequest('http://localhost/api/v1/auth/allowed-domains',{headers:{origin:'https://evil.test'}}),context)).status).toBe(403);
  });
});
describe('Edge routing policy',()=>{
  it('gives static catalogue queue priority and rejects unknown paths/HEAD/methods',()=>{
    expect(matchEndpoint('/api/v1/catalogue/requests/queue')?.operationId).toBe('catalogueQueue');
    expect(middleware(new NextRequest('http://local/api/docs')).headers.get('x-middleware-next')).toBe('1');
    expect(middleware(new NextRequest('http://local/api/docs',{method:'POST'})).status).toBe(405);
    expect(middleware(new NextRequest('http://local/api/docs',{headers:{origin:'https://untrusted.test'}})).status).toBe(403);
    expect(middleware(new NextRequest('http://local/api/v1/absent')).status).toBe(404);
    expect(middleware(new NextRequest('http://local/api/v1/catalogue/courses',{method:'HEAD'})).status).toBe(405);
    expect(methodNotAllowed(['GET']).headers.get('allow')).toBe('GET, OPTIONS');
  });
  it('CORS preflight uses an exact origin/method/header allowlist',()=>{
    vi.stubEnv('CORS_ALLOWED_ORIGINS','http://127.0.0.1:3001');
    const call=(origin:string,method='GET',headers='authorization')=>middleware(new NextRequest('http://local/api/v1/catalogue/courses',{method:'OPTIONS',headers:{origin,'access-control-request-method':method,'access-control-request-headers':headers}}));
    expect(call('http://127.0.0.1:3001').status).toBe(204);
    expect(call('https://evil.test').status).toBe(403);
    expect(call('http://127.0.0.1:3001','DELETE').status).toBe(403);
    expect(call('http://127.0.0.1:3001','GET','x-admin').status).toBe(403);
    expect(middleware(new NextRequest('http://local/api/v1/healthz')).headers.get('location')).toBeNull();
    vi.unstubAllEnvs();
  });
});

const routeModules = import.meta.glob<Record<string, (...args: never[]) => Response> & {runtime:string;dynamic:string}>('../src/app/**/route.ts');
describe('generated route modules',()=>{
  it.each(endpoints)('$operationId route remains Node-only with explicit method guards',async endpoint=>{
    const route = await routeModules[`../src/app${endpoint.path.replace(/\{(\w+)\}/g,'[$1]')}/route.ts`]();
    expect(route.runtime).toBe('nodejs');expect(route.dynamic).toBe('force-dynamic');
    expect(route.HEAD().status).toBe(405);
    expect(route[endpoint.method]).toBeTypeOf('function');
    for(const method of ['GET','POST','PUT','PATCH','DELETE']) {
      if(!endpoints.some(e=>e.path===endpoint.path && e.method===method)) expect(route[method]().status).toBe(405);
    }
  });
});
