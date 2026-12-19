import { describe,it,expect,vi,beforeEach,afterEach } from 'vitest';
import { getConfig,resetConfigForTest } from '@/lib/config';
import { getPool,poolBusy,withTx,closePool } from '@/lib/db';
import { actorTx } from '@/lib/domain/context';
import { operations as authOperations } from '@/lib/domain/auth';
import { getRedis,enforceRateLimit,getCachedProfile,cacheProfile,invalidateActor,closeRedis } from '@/lib/redis';
import { getNats,subjectForTopic,publishEvent,relayCommittedEvents,closeNats } from '@/lib/nats';
import { parsePage,parseSearchPage,listResponse } from '@/lib/pagination';
import { AppError,toAppError,errorResponse } from '@/lib/errors';
import { operations } from '@/lib/domain/operations';
import { env,id,result,time,context } from './helpers';
const mocks=vi.hoisted(()=>{
  const query=vi.fn();const release=vi.fn();
  return {query,release,pool:vi.fn(),connect:vi.fn(),end:vi.fn(),redis:vi.fn(),redisConnect:vi.fn(),eval:vi.fn(),get:vi.fn(),set:vi.fn(),del:vi.fn(),disconnect:vi.fn(),natsConnect:vi.fn(),publish:vi.fn(),drain:vi.fn(),ping:vi.fn(),flush:vi.fn(),probe:vi.fn()};
});
vi.mock('@/lib/minio',()=>({probeStorage:mocks.probe}));
vi.mock('pg',()=>({Pool:class { constructor(options:unknown){mocks.pool(options);}query=mocks.query;connect=mocks.connect;end=mocks.end;on=vi.fn();}}));
vi.mock('ioredis',()=>({default:class {constructor(...args:unknown[]){mocks.redis(...args);}status='wait';connect=mocks.redisConnect;eval=mocks.eval;get=mocks.get;set=mocks.set;del=mocks.del;disconnect=mocks.disconnect;ping=mocks.ping;on=vi.fn();}}));
vi.mock('nats',()=>({connect:mocks.natsConnect,JSONCodec:()=>({encode:(v:unknown)=>new TextEncoder().encode(JSON.stringify(v))})}));
beforeEach(()=>{
  for(const[k,v]of Object.entries(env))vi.stubEnv(k,v);resetConfigForTest();
  mocks.query.mockResolvedValue(result());mocks.connect.mockResolvedValue({query:mocks.query,release:mocks.release});mocks.end.mockResolvedValue(undefined);
  mocks.ping.mockResolvedValue('PONG');mocks.flush.mockResolvedValue(undefined);mocks.probe.mockResolvedValue(undefined);
  mocks.eval.mockResolvedValue([1,60]);mocks.redisConnect.mockResolvedValue(undefined);mocks.get.mockResolvedValue(null);mocks.set.mockResolvedValue('OK');mocks.del.mockResolvedValue(1);
  mocks.publish.mockResolvedValue({stream:'NUSTVERSE_EVENTS'});mocks.natsConnect.mockResolvedValue({jetstream:()=>({publish:mocks.publish}),drain:mocks.drain,flush:mocks.flush,isClosed:()=>false});
});
afterEach(async()=>{await closePool();await closeRedis();await closeNats();vi.clearAllMocks();vi.unstubAllEnvs();resetConfigForTest();});
describe('configuration',()=>{
  it('is lazy, singleton, secure and redacts invalid values',()=>{
    expect(getConfig()).toBe(getConfig());
    expect(getConfig().DB_MAX_CONNS).toBe(20);
    vi.stubEnv('DATABASE_URL','postgresql://postgres:do-not-expose@127.0.0.1/test');resetConfigForTest();
    try{getConfig();expect.fail();}catch(e){expect(String(e)).toContain('DATABASE_URL');expect(String(e)).not.toContain('do-not-expose');}
  });
  it.each([['STORAGE_PROVIDER','blob'],['DB_MAX_CONNS','21'],['STATUS_CACHE_TTL','16s'],['API_REQUEST_TIMEOUT','NaN'],['CORS_ALLOWED_ORIGINS','https://good.test/path'],['DATABASE_URL','redis://bad']])('rejects %s constraints',(key,value)=>{
    vi.stubEnv(key,value);resetConfigForTest();expect(()=>getConfig()).toThrow(key);
  });
  it.each(['HS256', 'ES256,ES256', 'ES256,', ''])('rejects the JWT allowlist %j', algorithms => {
    vi.stubEnv('SUPABASE_JWT_ALGORITHMS', algorithms);
    expect(() => getConfig()).toThrow('SUPABASE_JWT_ALGORITHMS');
  });
  it('requires verified TLS and asymmetric issuer configuration outside local',()=>{
    vi.stubEnv('APP_ENV','production');resetConfigForTest();expect(()=>getConfig()).toThrow('DB_REQUIRE_TLS');
    vi.stubEnv('SUPABASE_JWT_SECRET',undefined);vi.stubEnv('SUPABASE_JWKS_URL','https://auth.example.test/jwks');vi.stubEnv('DB_REQUIRE_TLS','true');vi.stubEnv('STORAGE_USE_SSL','true');
    for(const key of ['SUPABASE_URL','SUPABASE_JWT_ISSUER','AUTH_CONFIRM_REDIRECT_URL','STORAGE_PUBLIC_ENDPOINT'])vi.stubEnv(key,'https://example.test');
    vi.stubEnv('REDIS_URL','rediss://redis.example.test');vi.stubEnv('NATS_URL','tls://nats.example.test');vi.stubEnv('CORS_ALLOWED_ORIGINS','https://example.test');resetConfigForTest();
    expect(getConfig().APP_ENV).toBe('production');
    getPool();expect(mocks.pool.mock.calls.at(-1)?.[0].ssl).toEqual({rejectUnauthorized:true});
  });
});
describe('transaction boundaries',()=>{
  it('commits and releases, isolating read snapshots',async()=>{
    expect(await withTx(async tx=>{await tx.query('SELECT $1',[id]);return 'ok';},{readOnly:true})).toBe('ok');
    expect(mocks.query.mock.calls[0][0]).toContain('REPEATABLE READ READ ONLY');expect(mocks.query.mock.calls.at(-1)?.[0]).toBe('COMMIT');expect(mocks.release).toHaveBeenCalledOnce();
    expect(getPool()).toBe(getPool());
  });
  it('rolls back and retains original errors even when rollback fails',async()=>{
    const original=new Error('original');mocks.query.mockImplementation(async(sql:string)=>{if(sql==='ROLLBACK')throw new Error('rollback');return result();});
    await expect(withTx(async()=>{throw original;})).rejects.toBe(original);
    expect(mocks.release).toHaveBeenCalledWith(true);
    expect(mocks.release).toHaveBeenCalledOnce();
  });
  it('rolls back an aborted request before commit',async()=>{
    const controller=new AbortController();
    await expect(withTx(async()=>{controller.abort();},{signal:controller.signal})).rejects.toHaveProperty('name','AbortError');
    expect(mocks.query.mock.calls.some(([sql])=>sql==='COMMIT')).toBe(false);
    expect(mocks.query.mock.calls.some(([sql])=>sql==='ROLLBACK')).toBe(true);
  });
});
describe('pagination and errors',()=>{
  it.each(['page=0','page=-1','page=NaN','page=501','per_page=101','page=1&page=2','per_page=2.3','page=Infinity'])('rejects invalid %s',query=>expect(()=>parsePage(new URLSearchParams(query))).toThrow('bad_request'));
  it('handles exact final full pages and fixed search pagination',()=>{
    expect(parsePage(new URLSearchParams())).toEqual({page:1,per_page:20,offset:0});
    expect(listResponse(Array(20).fill(id),1,20,20).pagination.has_more).toBe(false);
    expect(listResponse([],3,20,undefined,false).items).toEqual([]);
    expect(()=>listResponse([],1,20)).toThrow();
    expect(parseSearchPage(new URLSearchParams('page=500'))).toBe(500);
    expect(()=>parseSearchPage(new URLSearchParams('per_page=30'))).toThrow();
  });
  it.each([['23505',409],['23514',422],['23503',422],['42501',403],['P0002',404],['22P02',400],['57014',503],['08006',503],['ECONNREFUSED',503],['P0001',500]])('maps SQLSTATE %s safely',(code,status)=>{
    const error=toAppError({code,message:'private sql and credentials'});expect(error.status).toBe(status);expect(error.message).not.toContain('private');
  });
  it('uses an explicit helper map and safe error envelope',async()=>{
    expect(toAppError({code:'P0001',message:'Further batch changes require administrator approval'},'changeOwnBatch').status).toBe(409);
    expect(toAppError(new SyntaxError()).status).toBe(400);
    const response=errorResponse(new AppError(429,'rate_limited',undefined,30),'synthetic-id');
    expect(response.headers.get('retry-after')).toBe('30');expect((await response.json()).error.request_id).toBe('synthetic-id');
  });
});
describe('Redis bounded limits and optional cache',()=>{
  it('uses atomic window counters, hashes keys and returns Retry-After',async()=>{
    await enforceRateLimit('private-ip',2,60);
    expect(mocks.eval.mock.calls[0][0]).toContain("if n == 1");expect(mocks.eval.mock.calls[0][2]).not.toContain('private-ip');
    mocks.eval.mockResolvedValue([3,42]);await expect(enforceRateLimit('private-ip',2,60)).rejects.toMatchObject({status:429,retryAfter:42});
    mocks.eval.mockRejectedValue(new Error('redis credentials'));await expect(enforceRateLimit('private-ip',2,60)).rejects.toMatchObject({status:503});
    await expect(enforceRateLimit('x',0,60)).rejects.toThrow('Invalid');
  });
  it('replaces Redis clients that exhausted their reconnect budget',()=>{
    const first=getRedis();Object.defineProperty(first,'status',{value:'end'});expect(getRedis()).not.toBe(first);
  });
  it('caps cache lifetimes, tolerates cache outage and invalidates state',async()=>{
    await cacheProfile(id,{display_name:'Synthetic'},60);expect(mocks.set.mock.calls[0].at(-1)).toBe(15);
    mocks.get.mockResolvedValue('{"display_name":"Synthetic"}');expect(await getCachedProfile(id)).toEqual({display_name:'Synthetic'});
    await invalidateActor(id);expect(mocks.del).toHaveBeenCalled();
    mocks.get.mockRejectedValue(new Error());expect(await getCachedProfile(id)).toBeUndefined();
    mocks.set.mockRejectedValue(new Error());await expect(cacheProfile(id,{},1)).resolves.toBeUndefined();
    mocks.del.mockRejectedValue(new Error());await expect(invalidateActor(id)).resolves.toBeUndefined();
    await expect(cacheProfile(id,{},0)).rejects.toThrow('TTL');
  });
});
describe('NATS durable relay',()=>{
  const event={event_id:id,entity_id:id,topic:'resource.check_requested',payload:{revision_id:id},created_at:time};
  it('separates encoded URL credentials from the SDK server address and enables verified TLS',async()=>{
    vi.stubEnv('NATS_URL','tls://worker:12345%40encoded@nats.example.test:4222');resetConfigForTest();
    await getNats();
    expect(mocks.natsConnect).toHaveBeenCalledWith(expect.objectContaining({servers:'nats.example.test:4222',user:'worker',pass:'12345@encoded',tls:{}}));
  });
  it('preserves Go event wire format, custom prefix and MsgID',async()=>{
    vi.stubEnv('NATS_SUBJECT_PREFIX','custom.events');resetConfigForTest();
    expect(subjectForTopic(event.topic)).toBe('custom.events.resource.check_requested');
    expect(()=>subjectForTopic('resource.*')).toThrow();
    await publishEvent(event);const call=mocks.publish.mock.calls[0];expect(JSON.parse(new TextDecoder().decode(call[1]))).toEqual(event);expect(call[2]).toEqual({msgID:id,timeout:2000});
    expect(await getNats()).toBe(await getNats());
  });
  it('updates delivery only after PubAck and remains accepted when broker is down',async()=>{
    mocks.query.mockImplementation(async(sql:string)=>sql.startsWith('SELECT')?result([event]):result([{id}]));
    expect(await relayCommittedEvents([id])).toBe(1);
    expect(mocks.query.mock.calls.at(-1)?.[0]).toContain('delivered_at IS NULL');
    mocks.publish.mockRejectedValue(new Error('broker down'));expect(await relayCommittedEvents([id])).toBe(0);
    expect(await relayCommittedEvents([])).toBe(0);
  });
  it('retains pending rows after PubAck/update crash and handles duplicate worker completion',async()=>{
    mocks.query.mockImplementation(async(sql:string)=>{if(sql.startsWith('SELECT'))return result([event]);throw new Error('crash');});
    expect(await relayCommittedEvents([id])).toBe(0);
    mocks.query.mockImplementation(async(sql:string)=>sql.startsWith('SELECT')?result([event]):result());
    expect(await relayCommittedEvents([id])).toBe(0);
    mocks.publish.mockResolvedValue({stream:'WRONG'});await expect(publishEvent(event)).rejects.toThrow('stream');
  });
  it('replaces closed connections after the bounded retry budget',async()=>{
    mocks.natsConnect.mockResolvedValueOnce({isClosed:()=>true,drain:mocks.drain});
    await getNats();await getNats();expect(mocks.natsConnect).toHaveBeenCalledTimes(2);
  });
  it('clears failed connection promises so a future request can reconnect',async()=>{
    mocks.natsConnect.mockRejectedValueOnce(new Error('down'));await expect(getNats()).rejects.toThrow('down');expect(await getNats()).toBeTruthy();
  });
});

describe('private readiness',()=>{
  it('connects lazy Redis and probes every dependency without leaking failures',async()=>{
    expect(await operations.readyz(context())).toEqual({status:'ready'});
    expect(mocks.ping).toHaveBeenCalled();expect(mocks.flush).toHaveBeenCalled();expect(mocks.probe).toHaveBeenCalled();
    mocks.probe.mockRejectedValue(new Error('private storage credential'));
    const unready=await operations.readyz(context());expect(unready).toBeInstanceOf(Response);
    if(unready instanceof Response){expect(unready.status).toBe(503);expect(await unready.json()).toEqual({status:'unready'});}
  });
});

describe('high load',()=>{
  const fill=(waitingCount:number)=>Object.assign(getPool(),{waitingCount,totalCount:5});
  it('stays ready while requests queue for a connection, and still probes the database otherwise',async()=>{
    fill(3);expect(poolBusy()).toBe(true);
    expect(await operations.readyz(context())).toEqual({status:'ready'});
    expect(mocks.query).not.toHaveBeenCalled();
    fill(0);const down=context();down.deps.db.query=vi.fn().mockRejectedValue(new Error('database down'));
    expect(await operations.readyz(down)).toBeInstanceOf(Response);
  });
  it.each(['timeout exceeded when trying to connect','Query read timeout','Connection terminated due to connection timeout','(EMAXCONNSESSION) max clients reached in session mode'])('answers 503 with Retry-After for %s',async message=>{
    const response=errorResponse(new Error(message),'request-1234');
    expect(response.status).toBe(503);expect(response.headers.get('Retry-After')).toBe('2');
    expect(await response.text()).not.toContain(message);
  });
  it('starts a transaction and its time limit in one round trip',async()=>{
    await withTx(async()=>undefined,{readOnly:true});
    expect(mocks.query.mock.calls).toHaveLength(2);
    expect(mocks.query.mock.calls[0][0]).toMatch(/READ ONLY; SET LOCAL statement_timeout = \d+$/);
  });
  it('checks the account again only for writes, and the guard for both',async()=>{
    const actor={id,emailVerified:true,complete:true,suspended:false,hasProfile:true,roles:['student' as const],scopes:[]};
    const read={...context(),actor};read.deps={...read.deps,withTx};
    await actorTx(read,'Student',true,async()=>undefined);
    expect(mocks.query.mock.calls.some(([sql])=>String(sql).includes('auth_user'))).toBe(false);
    await expect(actorTx({...read,actor:{...actor,suspended:true}},'Student',true,async()=>undefined)).rejects.toMatchObject({code:'account_suspended'});
    await expect(actorTx(read,'Student',false,async()=>undefined)).rejects.toMatchObject({code:'unauthorized'});
  });
  it('shares the public domain list for a short time and does not keep a failure',async()=>{
    const ctx=context();const query=vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(result([{domain:'seecs.edu.pk'}]));
    ctx.deps={...ctx.deps,db:{query}};
    await expect(authOperations.allowedDomains(ctx)).rejects.toThrow('down');
    expect(await authOperations.allowedDomains(ctx)).toEqual({domains:['seecs.edu.pk']});await authOperations.allowedDomains(ctx);
    expect(query).toHaveBeenCalledTimes(2);
    vi.useFakeTimers({now:Date.now()+31_000});try{await authOperations.allowedDomains(ctx);}finally{vi.useRealTimers();}
    expect(query).toHaveBeenCalledTimes(3);
  });
});
