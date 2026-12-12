import { describe,it,expect,vi } from 'vitest';
import { NextRequest } from 'next/server';
import { apiRoute } from '@/lib/http';
import { operations,streakDays } from '@/lib/domain/dashboard';
import { schemas } from '@/lib/validation';
import { actor,context,id,makeDeps,otherId,type QueryHandler } from './helpers';

const week=['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'];
const lastWeek=['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06'];
const input=(weeks_ago:number)=>({params:{},query:{weeks_ago},body:undefined});
const current=input(0);
const day=(date:string,current:boolean,n=0)=>({date,is_current:current,new_files:n,downloads:n,bookmarks:0,actions:n});

/** Answers each dashboard query by a fragment that only that query contains. */
function handler(over:Partial<Record<'days'|'grid'|'files'|'counts'|'active',unknown[]>>={}):QueryHandler {
  return sql=>{
    if(sql.includes('AS week_start')) return [{timezone:'Asia/Karachi',week_start:'2026-12-07',today:'2026-12-12'}];
    if(sql.includes('generate_series')) return (over.days ?? [...lastWeek.map(d=>day(d,false,1)),...week.map((d,i)=>day(d,true,i===4?3:0))]) as never[];
    if(sql.includes('AS day_index')) return (over.grid ?? [{day_index:4,hour:9,n:2},{day_index:4,hour:17,n:1},{day_index:9,hour:3,n:5}]) as never[];
    if(sql.includes('LIMIT 8')) return (over.files ?? [{resource_id:otherId,title:'Week 9 notes',course_code:'CS-250',resource_type_name:null,published_at:new Date('2026-12-11T04:00:00Z')}]) as never[];
    if(sql.includes('AS followed_courses')) return (over.counts ?? [{published:3,in_review:1,changes_requested:1,total:6,followed_courses:4}]) as never[];
    if(sql.includes('DISTINCT to_char')) return (over.active ?? [{day:'2026-12-10'},{day:'2026-12-11'},{day:'2026-12-08'}]) as never[];
    return [];
  };
}

type Deps=ReturnType<typeof makeDeps>;
const dashboardCalls=(deps:Deps)=>(deps.db.query as unknown as {mock:{calls:[string,unknown[]?][]}}).mock.calls.filter(([sql])=>!sql.includes('AS has_profile'));

describe('getDashboardStats',()=>{
  it('rejects a request without a verified actor',async()=>{
    await expect(operations.getDashboardStats({...context(makeDeps(handler())),actor:undefined},current)).rejects.toMatchObject({status:401});
  });
  it('rejects suspended students before reading any data',async()=>{
    const deps=makeDeps(handler(),{...actor,suspended:true});
    await expect(operations.getDashboardStats(context(deps,{...actor,suspended:true}),current)).rejects.toMatchObject({code:'account_suspended'});
  });
  it('binds the actor id and weeks_ago to every query and reads in a read-only transaction',async()=>{
    const deps=makeDeps(handler());
    await operations.getDashboardStats(context(deps),current);
    expect(deps.withTx).toHaveBeenCalledWith(expect.any(Function),expect.objectContaining({readOnly:true}));
    const calls=dashboardCalls(deps);
    expect(calls).toHaveLength(6);
    for(const [sql,values] of calls) {
      expect(sql).not.toMatch(/\$\{|'\s*\+/);
      if(sql.includes('AS week_start')) expect(values).toEqual([0]);
      else if(sql.includes('$2')) expect(values).toEqual([id,0]);
      else expect(values).toEqual([id]);
    }
  });
  it('moves every weekly figure back by weeks_ago but keeps uploads, follows and the streak current',async()=>{
    const deps=makeDeps(handler());
    const body=await operations.getDashboardStats(context(deps),input(3));
    expect(schemas.getDashboardStats.responses[200].safeParse(body).success).toBe(true);
    expect(body.weeks_ago).toBe(3);
    const calls=dashboardCalls(deps);
    const weekly=calls.filter(([sql])=>/generate_series|AS day_index|LIMIT 8/.test(sql));
    expect(weekly).toHaveLength(3);
    for(const [sql,values] of weekly) { expect(sql).toContain('7 * $2::int'); expect(values).toEqual([id,3]); }
    expect(calls.find(([sql])=>sql.includes('AS week_start'))?.[1]).toEqual([3]);
    expect(calls.find(([sql])=>sql.includes('DISTINCT to_char'))?.[1]).toEqual([id,0]);
    expect(calls.find(([sql])=>sql.includes('AS followed_courses'))?.[1]).toEqual([id]);
    expect(body.uploads).toEqual({published:3,in_review:1,changes_requested:1,total:6});
    expect(body.followed_courses).toBe(4);
    expect(body.streak_days).toBe(2);
  });
  it('defaults weeks_ago to 0 and rejects values outside 0 to 8 with 400',async()=>{
    const query=schemas.getDashboardStats.query;
    expect(query.parse({})).toEqual({weeks_ago:0});
    expect(query.parse({weeks_ago:'0'})).toEqual({weeks_ago:0});
    expect(query.parse({weeks_ago:'8'})).toEqual({weeks_ago:8});
    for(const bad of ['9','-1','01','1.5','x','']) expect(query.safeParse({weeks_ago:bad}).success).toBe(false);
    const operation=vi.fn();
    const route=apiRoute('getDashboardStats','Student',schemas.getDashboardStats,operation,makeDeps(handler()));
    const response=await route(new NextRequest('http://localhost/api/v1/me/dashboard-stats?weeks_ago=9'),{params:Promise.resolve({})});
    expect(response.status).toBe(400);
    expect(operation).not.toHaveBeenCalled();
    await route(new NextRequest('http://localhost/api/v1/me/dashboard-stats?weeks_ago=3'),{params:Promise.resolve({})});
    expect(operation).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({query:{weeks_ago:3}}));
  });
  it('returns the current week, last week totals, an hour grid and a schema-valid body',async()=>{
    const body=await operations.getDashboardStats(context(makeDeps(handler())),current);
    expect(schemas.getDashboardStats.responses[200].safeParse(body).success).toBe(true);
    expect(body.weeks_ago).toBe(0);
    expect(body.days.map(d=>d.date)).toEqual(week);
    expect(body.days[4]).toEqual({date:'2026-12-11',new_files:3,downloads:3,bookmarks:0,actions:3});
    expect(body.previous_week).toEqual({new_files:7,downloads:7,bookmarks:0,actions:7});
    expect(body.new_files_by_hour).toHaveLength(7);
    expect(body.new_files_by_hour.every(row=>row.length===24)).toBe(true);
    expect(body.new_files_by_hour[4][9]).toBe(2);
    expect(body.new_files_by_hour[4][17]).toBe(1);
    expect(body.new_files_by_hour.flat().reduce((a,b)=>a+b,0)).toBe(3);
    expect(body.new_files[0]).toEqual({resource_id:otherId,title:'Week 9 notes',course_code:'CS-250',published_at:'2026-12-11T04:00:00.000Z'});
    expect(body.uploads).toEqual({published:3,in_review:1,changes_requested:1,total:6});
    expect(body.followed_courses).toBe(4);
    expect(body.streak_days).toBe(2);
  });
  it('returns zeros, not gaps, for a student with no activity',async()=>{
    const body=await operations.getDashboardStats(context(makeDeps(handler({
      days:[...lastWeek.map(d=>day(d,false)),...week.map(d=>day(d,true))],grid:[],files:[],
      counts:[{published:0,in_review:0,changes_requested:0,total:0,followed_courses:0}],active:[],
    }))),current);
    expect(schemas.getDashboardStats.responses[200].safeParse(body).success).toBe(true);
    expect(body.new_files_by_hour.flat().every(n=>n===0)).toBe(true);
    expect(body.previous_week).toEqual({new_files:0,downloads:0,bookmarks:0,actions:0});
    expect(body.streak_days).toBe(0);
  });
  it('fails closed when platform settings are missing',async()=>{
    const deps=makeDeps(sql=>sql.includes('AS week_start')?[]:handler()(sql,[]));
    await expect(operations.getDashboardStats(context(deps),current)).rejects.toThrow();
  });
});

describe('streakDays',()=>{
  it('counts back from today when today is active',()=>{
    expect(streakDays(['2026-12-12','2026-12-11','2026-12-10','2026-12-08'],'2026-12-12')).toBe(3);
  });
  it('keeps a streak that ended yesterday and crosses month boundaries',()=>{
    expect(streakDays(['2026-11-30','2026-12-01'],'2026-12-02')).toBe(2);
  });
  it('is zero after a missed day',()=>{
    expect(streakDays(['2026-12-09'],'2026-12-12')).toBe(0);
    expect(streakDays([],'2026-12-12')).toBe(0);
  });
});
