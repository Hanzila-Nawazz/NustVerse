import { describe,it,expect } from 'vitest';
import { NextRequest } from 'next/server';
import { operations as moderation,shortReason } from '@/lib/domain/moderation';
import { customRoleCheck,type Actor } from '@/lib/auth';
import { apiRoute } from '@/lib/http';
import { schemas } from '@/lib/validation';
import { actor,context,id,otherId,makeDeps,time } from './helpers';

const admin: Actor={...actor,roles:['student','administrator']};
const moderator: Actor={...actor,roles:['student','moderator'],scopes:[{programme_id:otherId,programme_name:'Test',admission_year:2026,assigned_at:time}]};
const page={page:1,per_page:20};
const row=(n: number)=>({resource_id:id,title:`Notes ${n}`,status:'published',uploader_id:otherId,uploader_name:'Student',course_id:id,course_code:'CS101',course_title:'Testing',
  programme_names:['Test'],report_count:3,first_reported_at:new Date(time),last_reported_at:new Date(time),
  latest_reasons:[{reason:JSON.stringify({category:'wrong_course',details:'x'.repeat(500)}),created_at:time},{reason:'Plain text from an older report',created_at:time},{reason:JSON.stringify({category:'duplicate'}),created_at:time}]});
function capture(rows: unknown[]){
  const calls:{sql:string;values:unknown[]}[]=[];
  return {calls,handler:(sql: string,values: unknown[])=>{if(sql.includes('resource_reports')){calls.push({sql,values});return rows as never;}return [];}};
}

describe('listReports (GET /api/v1/moderation/reports)',()=>{
  it('refuses a plain student before reading reports',async()=>{
    const {calls,handler}=capture([]);
    await expect(moderation.listReports(context(makeDeps(handler)),{params:{},query:page,body:undefined})).rejects.toMatchObject({status:403});
    expect(calls).toHaveLength(0);
  });
  it('lets custom review roles view the list but keeps it read-only',()=>{
    const reviewer: Actor={...actor,roles:['student','study-lead'],permissions:[{module:'review',can_view:true,can_edit:false,can_remove:false}]};
    expect(()=>customRoleCheck(reviewer,'Reviewer','GET','/api/v1/moderation/reports')).not.toThrow();
    const curator: Actor={...actor,roles:['student','study-lead'],permissions:[{module:'catalogue',can_view:true,can_edit:true,can_remove:false}]};
    expect(()=>customRoleCheck(curator,'Reviewer','GET','/api/v1/moderation/reports')).toThrow(expect.objectContaining({status:403}));
  });
  it('gives administrators every programme, pages with has_more and sorts by report count',async()=>{
    const {calls,handler}=capture(Array.from({length:21},(_,n)=>row(n)));
    const result=await moderation.listReports(context(makeDeps(handler,admin),admin),{params:{},query:page,body:undefined});
    expect(calls).toHaveLength(1);
    const {sql,values}=calls[0];
    expect(values).toEqual([admin.id,true,null,21,0]);
    expect(sql).toContain("r.status IN ('published','hidden')");
    expect(sql).toContain('r.uploader_id<>$1');
    expect(sql).toContain('ORDER BY agg.report_count DESC,agg.first_reported_at,r.id');
    expect(result.items).toHaveLength(20);
    expect(result.pagination).toMatchObject({page:1,per_page:20,has_more:true});
    expect(schemas.listReports.responses[200].safeParse(JSON.parse(JSON.stringify(result))).success).toBe(true);
  });
  it('scopes moderators through can_moderate_course and passes the programme filter',async()=>{
    const {calls,handler}=capture([row(1)]);
    const result=await moderation.listReports(context(makeDeps(handler,moderator),moderator),{params:{},query:{page:2,per_page:5,programme_id:otherId},body:undefined});
    const {sql,values}=calls[0];
    expect(values).toEqual([moderator.id,false,otherId,6,5]);
    expect(sql).toContain('($2 OR app_private.can_moderate_course($1,o.course_id))');
    expect(sql).toContain('programme_id=$3');
    expect(result.pagination.has_more).toBe(false);
  });
  it('returns short reasons: category plus trimmed details, or plain text',async()=>{
    const {handler}=capture([row(1)]);
    const result=await moderation.listReports(context(makeDeps(handler,admin),admin),{params:{},query:page,body:undefined});
    const [first,second,third]=result.items[0].latest_reasons;
    expect(first.category).toBe('wrong_course');
    expect(first.details).toHaveLength(200);
    expect(second).toEqual({details:'Plain text from an older report',created_at:time});
    expect(third).toEqual({category:'duplicate',created_at:time});
    expect(shortReason('{"category":"not-a-category"}',time)).toEqual({details:'{"category":"not-a-category"}',created_at:time});
  });
  it('validates the query and serves the item shape through apiRoute',async()=>{
    expect(schemas.listReports.query.safeParse({programme_id:'nope'}).success).toBe(false);
    expect(schemas.listReports.query.safeParse({status:'open'}).success).toBe(false);
    const {handler}=capture([row(1)]);
    const deps=makeDeps(handler,admin);
    const route=apiRoute('listReports','Reviewer',schemas.listReports,moderation.listReports,deps);
    const response=await route(new NextRequest('http://local/api/v1/moderation/reports?programme_id='+otherId,{headers:{authorization:'Bearer synthetic'}}),{params:Promise.resolve({})});
    expect(response.status).toBe(200);
    const body=await response.json();
    expect(body.items[0]).toMatchObject({resource_id:id,report_count:3,programme_names:['Test'],status:'published'});
    expect(body.items[0].latest_reasons).toHaveLength(3);
  });
});
