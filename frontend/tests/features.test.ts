import { describe,it,expect,vi } from 'vitest';
import { NextRequest } from 'next/server';
import { operations as resources } from '@/lib/domain/resources';
import { operations as moderation } from '@/lib/domain/moderation';
import { operations as interactions } from '@/lib/domain/interactions';
import { operations as notifications } from '@/lib/domain/notifications';
import { settingDefaults } from '@/lib/settings';
import { operations as search } from '@/lib/domain/search';
import { operations as admin } from '@/lib/domain/admin';
import { schemas } from '@/lib/validation';
import { apiRoute } from '@/lib/http';
import { toAppError } from '@/lib/errors';
import { actor,context,id,otherId,makeDeps } from './helpers';
const page={page:1,per_page:20};
const input={params:{id},query:{},body:undefined};
describe('feature security boundaries',()=>{
  it.each([
    ['manageContribution',()=>resources.manageContribution(context(makeDeps()),input)],
    ['getResource',()=>resources.getResource(context(makeDeps()),input)],
    ['relatedResources',()=>resources.relatedResources(context(makeDeps()),{...input,query:page})],
    ['downloadURL',()=>resources.downloadURL(context(makeDeps()),{...input,params:{id,fileId:id},body:{}})],
    ['addBookmark',()=>interactions.addBookmark(context(makeDeps()),input)],
    ['reportResource',()=>interactions.reportResource(context(makeDeps()),{...input,body:{category:'duplicate'}})],
    ['readNotification',()=>notifications.readNotification(context(makeDeps()),input)],
    ['follow',()=>notifications.follow(context(makeDeps()),input)],
  ])('%s conceals unavailable and cross-owner objects',async(_name,run)=>{await expect((run as ()=>Promise<unknown>)()).rejects.toMatchObject({status:404});});
  it('rechecks suspension on writes and role loss inside the transaction',async()=>{
    const deps=makeDeps(()=>[],{...actor,suspended:true});
    await expect(resources.createDraft(context(deps),{params:{},query:{},body:{}})).rejects.toMatchObject({code:'account_suspended'});
    await expect(admin.stats(context(makeDeps()))).rejects.toMatchObject({status:403});
    await expect(moderation.moderationQueue(context(makeDeps()),{params:{},query:page,body:undefined})).rejects.toMatchObject({status:403});
  });
  it('requires scope and escalated administrator eligibility before hydration',async()=>{
    const reviewer={...actor,roles:['student','moderator'] as typeof actor.roles,scopes:[{programme_id:id,programme_name:'Test',admission_year:2026,assigned_at:new Date().toISOString()}]};
    const deps=makeDeps(sql=>sql.includes('AS in_scope')?[{id,in_scope:false,status:'pending_review'}]:[],reviewer);
    await expect(moderation.moderationDetail(context(deps,reviewer),input)).rejects.toMatchObject({status:404});
    const escalated=makeDeps(sql=>sql.includes('AS in_scope')?[{id,in_scope:true,is_escalated:true}]:[],reviewer);
    await expect(moderation.resourceHistory(context(escalated,reviewer),{...input,query:page})).rejects.toMatchObject({status:403});
  });
  it('makes hidden and missing interaction removals idempotent without counts',async()=>{
    expect(await interactions.removeHelpful(context(makeDeps()),input)).toEqual({resource_id:id,helpful_count:0,has_voted_helpful:false});
    expect(await interactions.removeBookmark(context(makeDeps()),input)).toEqual({resource_id:id,bookmarked:false});
  });
  it('uses own preferences without creating rows on GET',async()=>{
    const deps=makeDeps(sql=>sql.includes('account_addresses')?[{email:'student@example.test',verified:true}]:[{email_to:'student@example.test',email_enabled:true}]);
    expect(await notifications.getPreferences(context(deps))).toEqual({user_id:id,email_enabled:true,email_to:'student@example.test',addresses:[{email:'student@example.test',verified:true}]});
    expect(vi.mocked(deps.db.query).mock.calls.every(([sql])=>!String(sql).includes('INSERT'))).toBe(true);
  });
  it('rejects submission-header mismatches before touching domain state and applies matching Redis buckets',async()=>{
    const deps=makeDeps(),operation=vi.fn();
    const handler=apiRoute('submitResource','Owner',schemas.submitResource,operation,deps);
    const response=await handler(new NextRequest(`http://local/api/v1/resources/${id}/submit`,{method:'POST',headers:{'content-type':'application/json','idempotency-key':otherId},body:JSON.stringify({idempotency_key:id})}),{params:Promise.resolve({id})});
    expect(response.status).toBe(409);expect(operation).not.toHaveBeenCalled();
    const download=apiRoute('downloadURL','Student',schemas.downloadURL,async()=>{throw new Error();},deps);
    await download(new NextRequest(`http://local/api/v1/resources/${id}/files/${id}/download-url`,{method:'POST',headers:{'content-type':'application/json'},body:'{}'}),{params:Promise.resolve({id,fileId:id})});
    expect(deps.rateLimit).toHaveBeenLastCalledWith(`signing:${id}`,60,60);
    const searchHandler=apiRoute('search','Student',schemas.search,async()=>({items:[],pagination:{page:1,per_page:20,has_more:false}}),deps);
    await searchHandler(new NextRequest('http://local/api/v1/search'),{params:Promise.resolve({})});expect(deps.rateLimit).toHaveBeenLastCalledWith(`search:${id}`,60,60);
  });
  it('rejects mass assignment, invalid links, duplicate slots/tags/scopes, missing reasons and unsafe filenames',()=>{
    for(const[name,body]of [
      ['createDraft',{uploader_id:otherId}],['createDraft',{tag_ids:[id,id]}],['createRevision',{content_kind:'link',link_url:'file:///etc/passwd',confirm_sharing_rights:true}],['createRevision',{content_kind:'files',link_url:'https://example.test',confirm_sharing_rights:true}],['uploadURL',{slot:6,original_name:'x.pdf',byte_size:1}],['uploadURL',{slot:1,original_name:'../x.pdf',byte_size:1}],['uploadURL',{slot:1,original_name:'x.exe',byte_size:1}],['reviewResource',{decision:'rejected'}],['reportResource',{category:'other'}],['createAdminCampus',{name:'Test',city:'Test',code:'bad'}],['grantRole',{role_code:'student',reason:'Bad'}],['replaceScopes',{scopes:[{programme_id:id,admission_year:2026},{programme_id:id,admission_year:2026}],reason:'Bad'}],['updateAdminAllowedDomain',{school_id:id,clear_school:true,reason:'Bad'}],['mergeOfferings',{source_offering_id:id,target_offering_id:id,reason:'Bad'}],
    ] as const)expect(schemas[name].body.safeParse(body).success,name).toBe(false);
    expect(schemas.search.query.safeParse({per_page:'100'}).success).toBe(false);
    expect(schemas.revokeRole.params.safeParse({id,role:'student'}).success).toBe(false);
  });
  it('maps expected helper business errors and never reflects unknown text',()=>{
    for(const[operation,message,status]of [['submitResource','Daily upload limit reached',429],['submitResource','Idempotency key already used',409],['editMetadata','Contribution cannot be edited in its current state',409],['reviewResource','Invalid review decision',409],['reviewSupport','Request already reviewed',409]] as const)expect(toAppError({code:'P0001',message},operation).status).toBe(status);
    expect(toAppError({code:'P0001',message:'postgres://private'},'submitResource').code).toBe('internal_error');
  });
  it('checks an absent actor before optional search logging',async()=>{
    const deps=makeDeps();deps.settings=async()=>({...settingDefaults,'search.log_empty':true});
    await expect(search.search({...context(deps),actor:undefined,settings:await deps.settings()},{params:{},query:{page:1,sort:'relevance'},body:undefined})).rejects.toMatchObject({status:401});
  });
});
