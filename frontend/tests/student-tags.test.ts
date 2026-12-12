import { describe,it,expect,vi } from 'vitest';
import { operations as catalogue,normaliseTagName } from '@/lib/domain/catalogue';
import { schemas } from '@/lib/validation';
import { AppError } from '@/lib/errors';
import { context,id,makeDeps,time } from './helpers';

const tag={id,name:'past paper',is_active:true,created_at:time};
const input=(name: string)=>({params:{},query:{},body:{name}});

describe('student tag validation',()=>{
  it('accepts letters, digits, hyphens and single spaces within 2-24 characters',()=>{
    for(const name of ['ok','Past Paper','mid-term 2','a'.repeat(24)]) expect(schemas.createTag.body.safeParse({name}).success,name).toBe(true);
    for(const name of ['a','a'.repeat(25),'two  spaces','semi;colon','emoji 😀','under_score']) expect(schemas.createTag.body.safeParse({name}).success,name).toBe(false);
    expect(schemas.createTag.body.safeParse({name:'ok',reason:'x'}).success).toBe(false);
  });
  it('normalises case and whitespace',()=>{
    expect(normaliseTagName('  Past   Paper ')).toBe('past paper');
  });
});

describe('createTag',()=>{
  it('inserts a new tag with created_by and applies the per-student limit',async()=>{
    const calls: [string,unknown[]][]=[];
    const deps=makeDeps((q,v)=>{calls.push([q,v]);return q.includes('INSERT INTO public.tags')?[tag]:[];});
    const out=await catalogue.createTag(context(deps),input('Past Paper'));
    expect(out).toEqual(tag);
    const insert=calls.find(([q])=>q.includes('INSERT INTO public.tags'))!;
    expect(insert[1]).toEqual(['past paper',id]);
    expect(deps.rateLimit).toHaveBeenCalledWith(`tags:${id}`,20,3600);
  });
  it('returns the existing tag when the name is taken in any case',async()=>{
    const deps=makeDeps(q=>q.includes('WHERE lower(name)=lower($1)')?[tag]:[]);
    await expect(catalogue.createTag(context(deps),input('PAST paper'))).resolves.toEqual(tag);
  });
  it('refuses a deactivated tag',async()=>{
    const deps=makeDeps(q=>q.includes('WHERE lower(name)=lower($1)')?[{...tag,is_active:false}]:[]);
    await expect(catalogue.createTag(context(deps),input('past paper'))).rejects.toMatchObject({status:409,code:'tag_inactive'});
  });
  it('stops before any write when the rate limit is exceeded',async()=>{
    const deps=makeDeps();
    deps.rateLimit=vi.fn(async()=>{throw new AppError(429,'rate_limited',undefined,60);});
    await expect(catalogue.createTag(context(deps),input('notes'))).rejects.toMatchObject({status:429});
    expect(deps.withTx).not.toHaveBeenCalled();
  });
  it('requires an actor',async()=>{
    const ctx={...context(makeDeps()),actor:undefined};
    await expect(catalogue.createTag(ctx,input('notes'))).rejects.toMatchObject({status:401});
  });
});
