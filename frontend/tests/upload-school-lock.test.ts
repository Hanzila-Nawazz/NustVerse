import { describe,it,expect,vi } from 'vitest';
import type { PoolClient } from 'pg';
import { operations as resources,assertUploadSchool,offeringFor } from '@/lib/domain/resources';
import { operations as search } from '@/lib/domain/search';
import { actor,context,id,makeDeps,otherId } from './helpers';

const lockSql='allowed_email_domains';
const fakeTx=(row?: Record<string,unknown>)=>({query:vi.fn(async(sql:string)=>({rows:sql.includes(lockSql)&&row?[row]:[]}))} as unknown as PoolClient);

describe('upload school lock',()=>{
  it('rejects an offering from another school for a locked student',async()=>{
    await expect(assertUploadSchool(fakeTx({school_id:otherId,locked_school_id:id,approved:false}),actor,id)).rejects.toMatchObject({status:403,code:'school_locked'});
  });
  it('allows the locked school, an approved school change and central domains',async()=>{
    await expect(assertUploadSchool(fakeTx({school_id:id,locked_school_id:id,approved:false}),actor,id)).resolves.toBeUndefined();
    await expect(assertUploadSchool(fakeTx({school_id:otherId,locked_school_id:id,approved:true}),actor,id)).resolves.toBeUndefined();
    await expect(assertUploadSchool(fakeTx({school_id:otherId,locked_school_id:null,approved:false}),actor,id)).resolves.toBeUndefined();
  });
  it('does not lock built-in administrators or moderators, or drafts without an offering',async()=>{
    for(const roles of [['administrator'],['moderator','student']] as const){
      const tx=fakeTx({school_id:otherId,locked_school_id:id,approved:false});
      await expect(assertUploadSchool(tx,{...actor,roles:[...roles]},id)).resolves.toBeUndefined();
      expect(vi.mocked(tx.query)).not.toHaveBeenCalled();
    }
    await expect(assertUploadSchool(fakeTx({school_id:otherId,locked_school_id:id,approved:false}),actor,null)).resolves.toBeUndefined();
  });
  it('stops createDraft before any write',async()=>{
    const deps=makeDeps(sql=>sql.includes('FROM public.course_offerings o JOIN public.courses c')&&!sql.includes(lockSql)?[{id}]
      :sql.includes(lockSql)?[{school_id:otherId,locked_school_id:id,approved:false}]:[]);
    await expect(resources.createDraft(context(deps),{params:{},query:{},body:{offering_id:id,title:'Notes'}} as never)).rejects.toMatchObject({status:403,code:'school_locked'});
    expect(vi.mocked(deps.db.query).mock.calls.some(([sql])=>String(sql).startsWith('INSERT INTO public.resources'))).toBe(false);
  });
});

describe('uploads to any course',()=>{
  const steps=(...results:{id:string}[][])=>{
    const queue=[...results];
    return {query:vi.fn(async(sql:string)=>({rows:sql.includes('audit_log')?[]:queue.shift()??[]}))} as unknown as PoolClient;
  };
  const statements=(tx:PoolClient)=>vi.mocked(tx.query).mock.calls.map(([sql])=>String(sql));
  it('reuses an existing offering without writing',async()=>{
    const tx=steps([{id}]);
    await expect(offeringFor(tx,actor.id,{course_id:otherId})).resolves.toBe(id);
    expect(statements(tx).some(sql=>sql.startsWith('INSERT'))).toBe(false);
  });
  it('creates a missing offering with unknown term and instructor, and audits it',async()=>{
    const tx=steps([],[{id}]);
    await expect(offeringFor(tx,actor.id,{course_id:otherId})).resolves.toBe(id);
    expect(vi.mocked(tx.query).mock.calls[1][1]).toEqual([otherId,null,null]);
    expect(statements(tx).some(sql=>sql.includes('audit_log'))).toBe(true);
  });
  it('uses the offering another upload created first, and rejects unknown choices',async()=>{
    const raced=steps([],[],[{id}]);
    await expect(offeringFor(raced,actor.id,{course_id:otherId})).resolves.toBe(id);
    expect(statements(raced).some(sql=>sql.includes('audit_log'))).toBe(false);
    await expect(offeringFor(steps([],[],[]),actor.id,{course_id:otherId})).rejects.toMatchObject({status:422,code:'invalid_catalogue_choice'});
  });
  it('accepts offering_id or offering, never both',async()=>{
    const {createDraftSchema,updateDraftSchema}=await import('@/lib/validation');
    for(const schema of [createDraftSchema,updateDraftSchema]){
      expect(schema.body.safeParse({offering:{course_id:id}}).success).toBe(true);
      expect(schema.body.safeParse({offering:{course_id:id},offering_id:id}).success).toBe(false);
      expect(schema.body.safeParse({offering:{term_id:id}}).success).toBe(false);
    }
  });
});

describe('search totals',()=>{
  const page=(n:number,total:number)=>Array.from({length:n},(_,i)=>({resource_id:`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`,score:0,match_total:String(total)}));
  const run=async(rows:ReturnType<typeof page>,pageNumber=1)=>{
    const deps=makeDeps(sql=>sql.includes("setting('search.page_size')")?[{size:20}]:sql.includes('search_resources')?rows:[]);
    return search.search(context(deps),{params:{},query:{page:pageNumber,sort:'newest'},body:undefined} as never);
  };
  it('fills total from the window count and derives has_more',async()=>{
    expect((await run(page(20,37))).pagination).toEqual({page:1,per_page:20,total:37,has_more:true});
    expect((await run(page(17,37),2)).pagination).toEqual({page:2,per_page:20,total:37,has_more:false});
    expect((await run(page(20,20))).pagination).toEqual({page:1,per_page:20,total:20,has_more:false});
  });
  it('reports no total past the last page',async()=>{
    expect((await run([],5)).pagination).toEqual({page:5,per_page:20,has_more:false});
  });
});
