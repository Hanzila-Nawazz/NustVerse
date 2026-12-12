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
  return new SignJWT({session_id:otherId,...claims}).setProtectedHeader({alg:'HS256'}).setSubject(typeof claims.sub==='string'?claims.sub:id).setIssuer(typeof claims.iss==='string'?claims.iss:env.SUPABASE_JWT_ISSUER).setAudience(typeof claims.aud==='string'?claims.aud:'authenticated').setIssuedAt().setExpirationTime(typeof claims.exp==='number'?claims.exp:'5m').sign(new TextEncoder().encode(secret));
}
const request=(token:string)=>new Request('http://local',{headers:{authorization:`Bearer ${token}`}});
const productionIssuer = 'https://auth.example.test/auth/v1';
function configureProduction() {
  for (const [key, value] of Object.entries({
    APP_ENV: 'production',
    DB_REQUIRE_TLS: 'true',
    STORAGE_USE_SSL: 'true',
    SUPABASE_URL: 'https://auth.example.test',
    SUPABASE_JWT_ISSUER: productionIssuer,
    SUPABASE_JWKS_URL: `${productionIssuer}/.well-known/jwks.json`,
    AUTH_CONFIRM_REDIRECT_URL: 'https://app.example.test/verify',
    STORAGE_PUBLIC_ENDPOINT: 'https://files.example.test',
    CORS_ALLOWED_ORIGINS: 'https://app.example.test',
    REDIS_URL: 'rediss://redis.example.test',
    NATS_URL: 'tls://nats.example.test',
  })) vi.stubEnv(key, value);
  vi.stubEnv('SUPABASE_JWT_SECRET', undefined);
  resetConfigForTest();
}

function signAccessToken(
  key: CryptoKey, alg: 'ES256' | 'RS256', kid?: string, exp: number | string = '5m',
) {
  return new SignJWT({ session_id: otherId }).setProtectedHeader({ alg, kid }).setSubject(id)
    .setIssuer(productionIssuer).setAudience('authenticated').setIssuedAt().setExpirationTime(exp).sign(key);
}

describe('JWT and platform authorization',()=>{
  it('validates signatures and ignores user-provided platform roles',async()=>{
    const a=await authenticate(request(await jwt({role:'administrator',user_metadata:{roles:['administrator']}})));
    expect(a.roles).toEqual(['student']);
    await expect(authorize(a,'Admin')).rejects.toMatchObject({status:403});
  });
  it.each([{exp:1},{iss:'https://wrong.test'},{aud:'wrong'},{nbf:Math.floor(Date.now()/1000)+600},{sub:'bad'},{session_id:'bad'}])('rejects invalid claims %j',async claims=>{
    await expect(authenticate(request(await jwt(claims)))).rejects.toMatchObject({status:401});
  });
  it('rejects tampering, absent bearer and unknown subjects',async()=>{
    await expect(authenticate(request(await jwt({},'different-synthetic-secret-at-least-32')))).rejects.toMatchObject({status:401});
    await expect(authenticate(new Request('http://local'))).rejects.toMatchObject({status:401});
    const db={query:vi.fn(async()=>result())};
    await expect(loadActor(db,id)).rejects.toMatchObject({status:401});
  });
  it('forbids HMAC outside local even with otherwise secure settings',()=>{
    configureProduction();
    vi.stubEnv('SUPABASE_JWT_SECRET', env.SUPABASE_JWT_SECRET);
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
  it('caches ES256 keys and refreshes an unknown kid after the brief cooldown', async () => {
    configureProduction();
    const first = await generateKeyPair('ES256');
    const second = await generateKeyPair('ES256');
    const jwk1 = { ...await exportJWK(first.publicKey), kid: 'first', alg: 'ES256', use: 'sig' };
    const jwk2 = { ...await exportJWK(second.publicKey), kid: 'second', alg: 'ES256', use: 'sig' };
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ keys: [jwk1] }));
    vi.stubGlobal('fetch', fetcher);
    const current = request(await signAccessToken(first.privateKey, 'ES256', 'first'));
    const rotated = request(await signAccessToken(second.privateKey, 'ES256', 'second'));
    await expect(authenticate(current)).resolves.toMatchObject({ id });
    await expect(authenticate(current)).resolves.toMatchObject({ id });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0][0])).toBe(`${productionIssuer}/.well-known/jwks.json`);

    fetcher.mockImplementation(async () => Response.json({ keys: [jwk1, jwk2] }));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 1100);
    await expect(authenticate(rotated)).resolves.toMatchObject({ id });
    await expect(authenticate(current)).resolves.toMatchObject({ id });
    const unknown = request(await signAccessToken(first.privateKey, 'ES256', 'unknown'));
    await expect(authenticate(unknown)).rejects.toMatchObject({ status: 401 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    vi.setSystemTime(Date.now() + 1100);
    await expect(authenticate(unknown)).rejects.toMatchObject({ status: 401 });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('rejects missing kid, expired and legacy HS256 access tokens in production', async () => {
    configureProduction();
    vi.stubEnv('SUPABASE_JWKS_URL', `${productionIssuer}/invalid-token-test`);
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = { ...await exportJWK(publicKey), kid: 'current', alg: 'ES256' };
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ keys: [jwk] }));
    vi.stubGlobal('fetch', fetcher);
    const legacy = await jwt({ iss: productionIssuer });
    const noKid = await signAccessToken(privateKey, 'ES256');
    for (const token of [legacy, noKid]) {
      await expect(authenticate(request(token))).rejects.toMatchObject({ status: 401 });
    }
    expect(fetcher).not.toHaveBeenCalled();
    const expired = await signAccessToken(privateKey, 'ES256', 'current', Math.floor(Date.now() / 1000) - 10);
    await expect(authenticate(request(expired))).rejects.toMatchObject({ status: 401 });
    await expect(authenticate(request(await signAccessToken(privateKey, 'ES256', 'current'))))
      .resolves.toMatchObject({ id });
  });

  it('accepts an RS256 key only when the asymmetric allowlist includes RS256', async () => {
    configureProduction();
    vi.stubEnv('SUPABASE_JWKS_URL', `${productionIssuer}/rsa-test`);
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...await exportJWK(publicKey), kid: 'rsa', alg: 'RS256' };
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ keys: [jwk] }));
    vi.stubGlobal('fetch', fetcher);
    const rsaToken = request(await signAccessToken(privateKey, 'RS256', 'rsa'));
    await expect(authenticate(rsaToken)).rejects.toMatchObject({ status: 401 });
    expect(fetcher).not.toHaveBeenCalled();

    vi.stubEnv('SUPABASE_JWT_ALGORITHMS', 'ES256,RS256');
    resetConfigForTest();
    await expect(authenticate(rsaToken)).resolves.toMatchObject({ id });
  });
});
describe('Supabase boundary and signed hook',()=>{
  it('uses distinct stateless clients',()=>{ expect(supabase.createAuthClient()).not.toBe(supabase.createAuthClient()); });
  function authResponse(overrides:Record<string,unknown>={}) {
    return {access_token:session.access_token,refresh_token:session.refresh_token,expires_in:3600,token_type:'bearer',user:{id,email:'student@example.test',email_confirmed_at:'2026-11-29T00:00:00Z'},...overrides};
  }
  it('maps login, refresh, verify and logout and passes only caller credentials',async()=>{
    const fetcher=vi.fn<typeof fetch>(async()=>Response.json(authResponse()));vi.stubGlobal('fetch',fetcher);
    for(const call of [()=>supabase.login({emails:['a@example.test'],password:'synthetic1'}),()=>supabase.refresh({refresh_token:'synthetic-refresh'}),()=>supabase.verifyEmail({token_hash:'synthetic-hash',type:'signup'})]) expect(await call()).toEqual(session);
    fetcher.mockImplementation(async()=>new Response(null,{status:204}));
    await expect(supabase.logout('caller-token')).resolves.toBeUndefined();
    expect(fetcher.mock.calls.at(-1)?.[0]).toContain('/auth/v1/logout?scope=local');
  });
  it('protects signup/resend enumeration and detects unsafe confirmation settings',async()=>{
    const fetcher=vi.fn<typeof fetch>(async()=>Response.json({user:{id,email:'a@example.test'},session:null}));vi.stubGlobal('fetch',fetcher);
    expect(await supabase.register({email:'a@example.test'})).toEqual({exists:false});
    await supabase.register({email:'a@example.test'});
    const sent=fetcher.mock.calls.map(([,init])=>JSON.parse(String(init?.body)).password as string);
    expect(new Set(sent).size).toBe(2); // Every sign-up gets its own unknown password.
    for(const password of sent) expect(password).toMatch(/^[\w-]{43}aA1!$/);
    fetcher.mockImplementation(async()=>Response.json({id,email:'a@example.test',identities:[]}));
    expect(await supabase.register({email:'a@example.test'})).toEqual({exists:true});
    fetcher.mockImplementation(async()=>Response.json({error_code:'user_already_exists',msg:'private'},{status:422}));
    expect(await supabase.register({email:'a@example.test'})).toEqual({exists:true});
    await expect(supabase.resend({email:'a@example.test'})).resolves.toBeUndefined();
    fetcher.mockImplementation(async()=>Response.json(authResponse()));
    await expect(supabase.register({email:'a@example.test'})).rejects.toMatchObject({status:503});
  });
  it('tries the student\'s other address only when this password does not open the typed one',async()=>{
    const input={emails:['x@seecs.edu.pk','x@student.nust.edu.pk'],password:'synthetic1'};
    const sent=(fetcher:ReturnType<typeof vi.fn<typeof fetch>>)=>fetcher.mock.calls.map(([,init])=>JSON.parse(String(init?.body)).email);
    for(const error_code of ['invalid_credentials','email_not_confirmed']){
      const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({error_code,msg:'private'},{status:400})).mockResolvedValueOnce(Response.json(authResponse()));vi.stubGlobal('fetch',fetcher);
      expect(await supabase.login(input)).toEqual(session);
      expect(sent(fetcher)).toEqual(input.emails);
    }
    for(const [status,error_code,expected] of [[429,'over_request_rate_limit',429],[500,'unexpected_failure',503],[400,'user_banned',401]] as const){
      const fetcher=vi.fn<typeof fetch>(async()=>Response.json({error_code,msg:'private'},{status}));vi.stubGlobal('fetch',fetcher);
      await expect(supabase.login(input)).rejects.toMatchObject({status:expected});
      expect(new Set(sent(fetcher))).toEqual(new Set([input.emails[0]]));
    }
    const denied=vi.fn<typeof fetch>(async()=>Response.json({error_code:'invalid_credentials',msg:'private'},{status:400}));vi.stubGlobal('fetch',denied);
    await expect(supabase.login(input)).rejects.toMatchObject({status:401,code:'unauthorized'});
    await expect(supabase.login({...input,emails:[input.emails[0]]})).rejects.toMatchObject({status:401});
    expect(denied).toHaveBeenCalledTimes(3);
  });
  it.each(['recovery','invite','magiclink'] as const)('passes the provider %s type without changing the proof',async type=>{
    const fetcher=vi.fn<typeof fetch>(async()=>Response.json(authResponse()));vi.stubGlobal('fetch',fetcher);
    expect(await supabase.verifyEmail({token_hash:'synthetic-hash',type})).toEqual(session);
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({token_hash:'synthetic-hash',type});
  });
  it('distinguishes first and final email-change confirmations',async()=>{
    const fetcher=vi.fn<typeof fetch>(async()=>Response.json({msg:'Confirm from the other inbox'}));vi.stubGlobal('fetch',fetcher);
    const input={token_hash:'synthetic-hash',type:'email_change'} as const;
    expect(await supabase.verifyEmail(input)).toEqual({email_change_pending:true});
    fetcher.mockImplementation(async()=>Response.json(authResponse()));
    expect(await supabase.verifyEmail(input)).toEqual({email_change_pending:false});
  });
  it('uses the fixed redirect, caller JWT and documented Auth methods',async()=>{
    const fetcher=vi.fn<typeof fetch>(async()=>Response.json({}));vi.stubGlobal('fetch',fetcher);
    await supabase.requestPasswordReset('a@example.test');
    await supabase.requestEmailChange('caller','new@example.test');
    await supabase.requestReauthentication('caller');
    await supabase.changePassword('caller',{password:'updated123',nonce:'012345'});
    const calls=fetcher.mock.calls.map(([url,init])=>({url:new URL(String(url)),init}));
    expect(calls.map(({url,init})=>[url.pathname,init?.method])).toEqual([['/auth/v1/recover','POST'],['/auth/v1/user','PUT'],['/auth/v1/reauthenticate','GET'],['/auth/v1/user','PUT']]);
    expect(calls.slice(0,2).map(({url})=>url.searchParams.get('redirect_to'))).toEqual(Array(2).fill(env.AUTH_CONFIRM_REDIRECT_URL));
    expect(calls.slice(1).map(({init})=>new Headers(init?.headers).get('authorization'))).toEqual(Array(3).fill('Bearer caller'));
    expect(JSON.parse(String(calls[3].init?.body))).toEqual({password:'updated123',nonce:'012345'});
  });
  it.each([
    ['reauthentication_needed',403,'reauthentication_required'],
    ['reauthentication_not_valid',403,'reauthentication_invalid'],
    ['same_password',422,'password_unchanged'],
    ['weak_password',422,'password_weak'],
    ['email_exists',409,'email_unavailable'],
  ])('maps Auth account errors %s',async(providerCode,status,code)=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error_code:providerCode,msg:'private'},{status:400})));
    await expect(supabase.changePassword('caller',{password:'updated123'})).rejects.toMatchObject({status,code});
  });
  it('reports a leaked password apart from a weak one',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error_code:'weak_password',msg:'private',weak_password:{reasons:['pwned']}},{status:422})));
    await expect(supabase.changePassword('caller',{password:'updated123'})).rejects.toMatchObject({status:422,code:'password_leaked'});
  });
  it.each([400,401,422,429,500])('sanitizes Auth status %i',async status=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({code:'invalid_credentials',msg:'secret-email'},{status})));
    await expect(supabase.login({emails:['a@example.test'],password:'synthetic1'})).rejects.toMatchObject({status:status===429?429:status>=500?503:401});
  });
  it('rejects unconfirmed sessions and unavailable logout transport',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json(authResponse({user:{id,email:'a@example.test'}}))));
    await expect(supabase.login({emails:['a@example.test'],password:'synthetic1'})).rejects.toMatchObject({status:401});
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
