import { describe,it,expect,vi,afterEach,beforeEach } from 'vitest';
import { SignJWT,generateKeyPair,exportJWK } from 'jose';
import { Webhook } from 'standardwebhooks';
import { authenticate,authorize,loadActor,requireOwner,requireReviewer } from '@/lib/auth';
import * as supabase from '@/lib/supabase';
import { getConfig,resetConfigForTest } from '@/lib/config';
import { getPool } from '@/lib/db';
import { id,otherId,actor,env,result,actorRow,session } from './helpers';
vi.mock('@/lib/db',()=>({getPool:vi.fn()}));
beforeEach(()=>{ for(const [k,v] of Object.entries(env)) vi.stubEnv(k,v);resetConfigForTest();vi.mocked(getPool).mockReturnValue({query:vi.fn(async()=>result([actorRow()]))} as unknown as ReturnType<typeof getPool>); });
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();resetConfigForTest();});
async function jwt(claims: Record<string,unknown> = {},secret=env.SUPABASE_JWT_SECRET) {
  return new SignJWT({...claims}).setProtectedHeader({alg:'HS256'}).setSubject(typeof claims.sub==='string'?claims.sub:id).setIssuer(typeof claims.iss==='string'?claims.iss:env.SUPABASE_JWT_ISSUER).setAudience(typeof claims.aud==='string'?claims.aud:'authenticated').setIssuedAt().setExpirationTime(typeof claims.exp==='number'?claims.exp:'5m').sign(new TextEncoder().encode(secret));
}
const request=(token:string)=>new Request('http://local',{headers:{authorization:`Bearer ${token}`}});
describe('JWT and platform authorization',()=>{
  it('validates signatures and ignores user-provided platform roles',async()=>{
    const a=await authenticate(request(await jwt({role:'administrator',user_metadata:{roles:['administrator']}})));
    expect(a.roles).toEqual(['student']);
    await expect(authorize(a,'Admin')).rejects.toMatchObject({status:403});
  });
  it.each([{exp:1},{iss:'https://wrong.test'},{aud:'wrong'},{nbf:Math.floor(Date.now()/1000)+600},{sub:'bad'}])('rejects invalid claims %j',async claims=>{
    await expect(authenticate(request(await jwt(claims)))).rejects.toMatchObject({status:401});
  });
  it('rejects tampering, absent bearer and unknown subjects',async()=>{
    await expect(authenticate(request(await jwt({},'different-synthetic-secret-at-least-32')))).rejects.toMatchObject({status:401});
    await expect(authenticate(new Request('http://local'))).rejects.toMatchObject({status:401});
    const db={query:vi.fn(async()=>result())};
    await expect(loadActor(db,id)).rejects.toMatchObject({status:401});
  });
  it('forbids HMAC outside local even with otherwise secure settings',()=>{
    vi.stubEnv('APP_ENV','production');resetConfigForTest();
    expect(()=>getConfig()).toThrow('SUPABASE_JWT_SECRET');
  });
  it('allows onboarding/token and suspended appeals with exact boundaries',async()=>{
    const incomplete={...actor,complete:false,hasProfile:false,emailVerified:false};
    await expect(authorize(incomplete,'Token')).resolves.toBeUndefined();
    await expect(authorize({...incomplete,emailVerified:true},'Verified')).resolves.toBeUndefined();
    await expect(authorize({...actor,suspended:true},'Appeal')).resolves.toBeUndefined();
    await expect(authorize({...actor,hasProfile:false},'Appeal')).rejects.toMatchObject({code:'profile_incomplete'});
    await expect(authorize(undefined,'Student')).rejects.toMatchObject({status:401});
    await expect(authorize({...actor,roles:[]},'Student')).rejects.toMatchObject({status:403});
    await expect(authorize({...actor,roles:['student','moderator'],scopes:[]},'Reviewer')).rejects.toMatchObject({status:403});
  });
  it('requires owned lineage and scoped reviewer SQL, without revealing private records',async()=>{
    const query=vi.fn(async(sql:string)=>result(sql.includes('AS has_profile')?[actorRow()]:[]));
    await expect(requireOwner({query},actor,id,otherId)).rejects.toMatchObject({status:404});
    query.mockImplementation(async(sql:string)=>result(sql.includes('AS has_profile')?[actorRow()]:[{id}]));
    await expect(requireOwner({query},actor,id,id,id)).resolves.toBeUndefined();
    await expect(requireOwner({query},actor,id,undefined,id)).rejects.toMatchObject({status:404});
    query.mockImplementation(async(sql:string)=>result(sql.includes('AS has_profile')?[actorRow({...actor,roles:['student','administrator']})]:[]));
    await expect(requireReviewer({query},actor,id)).rejects.toMatchObject({status:404});
    query.mockImplementation(async(sql:string)=>result(sql.includes('AS has_profile')?[actorRow({...actor,roles:['student','administrator']})]:[{id}]));
    await expect(requireReviewer({query},actor,id)).resolves.toBeUndefined();
  });
  it('resolves asymmetric JWKS and refreshes an unknown kid',async()=>{
    const first=await generateKeyPair('ES256');const second=await generateKeyPair('ES256');
    const jwk1={...await exportJWK(first.publicKey),kid:'first',alg:'ES256',use:'sig'};
    const jwk2={...await exportJWK(second.publicKey),kid:'second',alg:'ES256',use:'sig'};
    vi.stubEnv('SUPABASE_JWKS_URL','http://127.0.0.1:9999/jwks');resetConfigForTest();
    const fetcher=vi.fn<typeof fetch>(async()=>Response.json({keys:[jwk1]}));vi.stubGlobal('fetch',fetcher);
    const sign=(key:typeof first.privateKey,kid:string)=>new SignJWT({}).setProtectedHeader({alg:'ES256',kid}).setSubject(id).setIssuer(env.SUPABASE_JWT_ISSUER).setAudience('authenticated').setIssuedAt().setExpirationTime('5m').sign(key);
    expect((await authenticate(request(await sign(first.privateKey,'first')))).id).toBe(id);
    fetcher.mockImplementation(async()=>Response.json({keys:[jwk2]}));
    vi.useFakeTimers();vi.setSystemTime(new Date(Date.now()+1100));
    expect((await authenticate(request(await sign(second.privateKey,'second')))).id).toBe(id);
    await expect(authenticate(request(await sign(first.privateKey,'unknown')))).rejects.toMatchObject({status:401});
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
describe('Supabase boundary and signed hook',()=>{
  it('uses distinct stateless clients',()=>{ expect(supabase.createAuthClient()).not.toBe(supabase.createAuthClient()); });
  function authResponse(overrides:Record<string,unknown>={}) {
    return {access_token:session.access_token,refresh_token:session.refresh_token,expires_in:3600,token_type:'bearer',user:{id,email:'student@example.test',email_confirmed_at:'2026-11-29T00:00:00Z'},...overrides};
  }
  it('maps login, refresh, verify and logout and passes only caller credentials',async()=>{
    const fetcher=vi.fn<typeof fetch>(async()=>Response.json(authResponse()));vi.stubGlobal('fetch',fetcher);
    for(const call of [()=>supabase.login({email:'a@example.test',password:'synthetic1'}),()=>supabase.refresh({refresh_token:'synthetic-refresh'}),()=>supabase.verifyEmail({token_hash:'synthetic-hash',type:'signup'})]) expect(await call()).toEqual(session);
    fetcher.mockImplementation(async()=>new Response(null,{status:204}));
    await expect(supabase.logout('caller-token')).resolves.toBeUndefined();
    expect(fetcher.mock.calls.at(-1)?.[0]).toContain('/auth/v1/logout?scope=local');
  });
  it('protects signup/resend enumeration and detects unsafe confirmation settings',async()=>{
    const fetcher=vi.fn<typeof fetch>(async()=>Response.json({user:{id,email:'a@example.test'},session:null}));vi.stubGlobal('fetch',fetcher);
    expect(await supabase.register({email:'a@example.test',password:'synthetic1'})).toEqual({verification_required:true});
    fetcher.mockImplementation(async()=>Response.json({error_code:'user_already_exists',msg:'private'},{status:422}));
    expect(await supabase.register({email:'a@example.test',password:'synthetic1'})).toEqual({verification_required:true});
    expect(await supabase.resend({email:'a@example.test'})).toEqual({verification_required:true});
    fetcher.mockImplementation(async()=>Response.json(authResponse()));
    await expect(supabase.register({email:'a@example.test',password:'synthetic1'})).rejects.toMatchObject({status:503});
  });
  it.each([400,401,422,429,500])('sanitizes Auth status %i',async status=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({code:'invalid_credentials',msg:'secret-email'},{status})));
    await expect(supabase.login({email:'a@example.test',password:'synthetic1'})).rejects.toMatchObject({status:status===429?429:status>=500?503:401});
  });
  it('rejects unconfirmed sessions and unavailable logout transport',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json(authResponse({user:{id,email:'a@example.test'}}))));
    await expect(supabase.login({email:'a@example.test',password:'synthetic1'})).rejects.toMatchObject({status:401});
    vi.stubGlobal('fetch',vi.fn(async()=>{throw new Error('secret-network');}));
    await expect(supabase.logout('caller')).rejects.toMatchObject({status:503});
  });
  it('authenticates raw body, rejects stale/tampered signatures and accepts provider extras',()=>{
    const raw=JSON.stringify({user:{id,email:'a@example.test',extra:'provider'},metadata:{test:true},extra:'provider'});
    const webhook=new Webhook(env.SUPABASE_AUTH_HOOK_SECRET);
    const headers=(date:Date)=>new Headers({'webhook-id':'synthetic-hook','webhook-timestamp':String(Math.floor(date.getTime()/1000)),'webhook-signature':webhook.sign('synthetic-hook',date,raw)});
    expect(supabase.verifyAuthHook(raw,headers(new Date())).user.id).toBe(id);
    expect(()=>supabase.verifyAuthHook(raw+' ',headers(new Date()))).toThrow('unauthorized');
    expect(()=>supabase.verifyAuthHook(raw,headers(new Date(Date.now()-600000)))).toThrow('unauthorized');
    expect(()=>supabase.verifyAuthHook(raw,new Headers())).toThrow('unauthorized');
  });
});
