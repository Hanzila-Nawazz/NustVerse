import { settingDefaults } from '@/lib/settings';
import { describe,it,expect,beforeAll,afterAll,vi } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import { getPool,withTx,closePool } from '@/lib/db';
import { loadActor } from '@/lib/auth';
import { resetConfigForTest } from '@/lib/config';
import { schemas,type OperationId } from '@/lib/validation';
import { operations as resources } from '@/lib/domain/resources';
import { operations as interactions } from '@/lib/domain/interactions';
import { operations as moderation } from '@/lib/domain/moderation';
import { operations as search } from '@/lib/domain/search';
import { operations as notifications } from '@/lib/domain/notifications';
import { operations as catalogue } from '../src/lib/domain/catalogue';
import { operations as admin,roleAuditId } from '@/lib/domain/admin';
import { operations as accounts } from '@/lib/domain/accounts';
import type { RequestContext } from '@/lib/http';
import { env,id,otherId,context,makeDeps } from './helpers';
import * as storage from '@/lib/minio';
const adminId='33333333-3333-4333-8333-333333333333';
const fourth='44444444-4444-4444-8444-444444444444',fifth='55555555-5555-4555-8555-555555555555';
const enabled=process.env.LOCAL_INTEGRATION==='true';
const all={...resources,...interactions,...moderation,...search,...notifications,...admin,...catalogue,...accounts} as unknown as Record<string,(ctx:RequestContext,input:unknown)=>Promise<unknown>>;
const reason='Synthetic integration review';
type Raw={params?:Record<string,string>;body?:unknown;query?:Record<string,string|undefined>};
describe.skipIf(!enabled)('remaining API against all migrations in disposable PostgreSQL',()=>{
  let fixtures:Pool;
  beforeAll(()=>{
    const url=new URL(process.env.API_TEST_DATABASE_URL??'');if(url.protocol!=='postgresql:'||url.hostname!=='127.0.0.1'||!['api_fixture','nustverse_api'].includes(url.username)||url.pathname!=='/nustverse_api_test')throw new Error('Disposable loopback fixture required');
    const fixtureUrl=new URL(process.env.API_FIXTURE_DATABASE_URL??url.toString());
    if(fixtureUrl.protocol!=='postgresql:'||fixtureUrl.hostname!=='127.0.0.1'||fixtureUrl.username!=='api_fixture'||fixtureUrl.pathname!=='/nustverse_api_test')throw new Error('Disposable fixture control connection required');
    fixtures=new Pool({connectionString:fixtureUrl.toString(),max:2});
    for(const[k,v]of Object.entries({...env,DATABASE_URL:url.toString()}))vi.stubEnv(k,v);resetConfigForTest();
  });
  afterAll(async()=>{vi.restoreAllMocks();await closePool();await fixtures?.end();vi.unstubAllEnvs();resetConfigForTest();});
  async function fixtureTx(fn:(tx:PoolClient)=>Promise<void>){
    const tx=await fixtures.connect();try{await tx.query('BEGIN');await fn(tx);await tx.query('COMMIT');}
    catch(error){await tx.query('ROLLBACK');throw error;}finally{tx.release();}
  }
  async function ctx(subject=otherId){const deps=makeDeps();deps.db=getPool();deps.withTx=withTx;return context(deps,await loadActor(getPool(),subject));}
  async function call(name:OperationId,raw:Raw={},subject=otherId){
    const schema=schemas[name];const input={params:schema.params.parse(raw.params??{}),query:schema.query.parse(raw.query??{}),body:schema.body.parse(raw.body)};
    const value=await all[name](await ctx(subject),input);const wire=value===undefined?undefined:JSON.parse(JSON.stringify(value));
    const parsed=schema.responses[Number(Object.keys(schema.responses)[0])].safeParse(wire);
    expect(parsed.error?.message).toBeUndefined();return value as Record<string,unknown>;
  }
  async function finishContentCheck(tx: PoolClient, revision: string, textScore: number) {
    const {rows:[job]} = await tx.query('SELECT app_private.claim_content_check(NULL,$1) AS payload',[revision]);
    await tx.query("SELECT app_private.complete_content_check($1,1,'local',$2,0.05)", [job.payload.id,textScore]);
  }
  let resourceId:string,revisionId:string,fileId:string,sessionId:string;
  it('creates incomplete drafts, revisions and private management projections with owner/state boundaries',async()=>{
    const empty=await call('createDraft',{body:{}});expect(empty.status).toBe('draft');
    await call('deleteDraft',{params:{id:empty.id as string}});
    const draft=await call('createDraft',{body:{title:'Synthetic resource notes',offering_id:id,resource_type_id:id,tag_ids:[id]}});resourceId=draft.id as string;
    const revision=await call('createRevision',{params:{id:resourceId},body:{content_kind:'files',confirm_sharing_rights:true}});revisionId=revision.id as string;
    const own=await call('manageContribution',{params:{id:resourceId}});expect(own.current_revision_id).toBe(revisionId);
    await expect(call('manageContribution',{params:{id:resourceId}},adminId)).rejects.toMatchObject({status:404});
    await call('updateDraft',{params:{id:resourceId},body:{description:'Synthetic description',tag_ids:[]}});
    // Any course works without a prepared offering, and repeated uploads share the created one.
    const before=Number((await getPool().query('SELECT count(*) AS n FROM public.course_offerings')).rows[0].n);
    const fresh=await Promise.all([1,2].map(()=>call('createDraft',{body:{title:'New combination',offering:{course_id:id}}})));
    expect(fresh[0].offering_id).toBe(fresh[1].offering_id);
    const after=Number((await getPool().query('SELECT count(*) AS n FROM public.course_offerings')).rows[0].n);
    expect(after-before).toBeLessThanOrEqual(1);
    for(const item of fresh)await call('deleteDraft',{params:{id:item.id as string}});
    await expect(call('createDraft',{body:{offering:{course_id:crypto.randomUUID()}}})).rejects.toMatchObject({code:'invalid_catalogue_choice'});
    await call('editMetadata',{params:{id:resourceId},body:{title:'Synthetic resource notes',description:null,tag_ids:[id]}});
    await call('getQuota');expect((await call('listMyResources')).items).toHaveLength(1);
  });
  it('serializes upload slots, completes while the signed link is live, conditionally pins bytes and blocks old-lineage mutation',async()=>{
    vi.spyOn(storage,'createUpload').mockImplementation(async input=>({url:'http://127.0.0.1/synthetic-put',method:'PUT',headers:{'Content-Length':String(input.byteSize),'Content-Type':input.contentType},expires_at:input.expiresAt.toISOString()}));
    const upload=await call('uploadURL',{params:{id:resourceId,revisionId},body:{slot:1,original_name:'notes.pdf',byte_size:42}});fileId=upload.file_id as string;sessionId=upload.session_id as string;
    const p={id:resourceId,revisionId,fileId};
    await expect(call('uploadURL',{params:{id:resourceId,revisionId},body:{slot:1,original_name:'notes.pdf',byte_size:42}})).rejects.toHaveProperty('code','23505');
    await expect(call('removeDraftFile',{params:p})).rejects.toMatchObject({code:'upload_not_finalized'});
    const created=new Date(Date.now()-5000),expires=new Date(created.getTime()+600000),lastModified=new Date(Math.floor(created.getTime()/1000)*1000);
    await fixtures.query("UPDATE public.upload_sessions SET created_at=$2::timestamptz+interval '321 microseconds',expires_at=$3 WHERE id=$1",[sessionId,created,expires]);
    const head=vi.spyOn(storage,'headQuarantine').mockResolvedValue({size:43,lastModified,etag:'a'.repeat(32)});
    await expect(call('completeUpload',{params:p,body:{session_id:sessionId}})).rejects.toMatchObject({code:'invalid_upload'});
    head.mockResolvedValue({size:42,lastModified,etag:'a'.repeat(32)});
    const pin=vi.spyOn(storage,'pinQuarantine').mockResolvedValue();
    await call('completeUpload',{params:p,body:{session_id:sessionId}});expect(pin).toHaveBeenCalledWith(`${resourceId}/${fileId}`,`${resourceId}/${revisionId}/${fileId}`,'a'.repeat(32));
    await call('completeUpload',{params:p,body:{session_id:sessionId}});expect(pin).toHaveBeenCalledTimes(1);
    const file=(await getPool().query('SELECT object_key,upload_completed_at FROM public.resource_files WHERE id=$1',[fileId])).rows[0];expect(file.object_key).toBe(`${resourceId}/${revisionId}/${fileId}`);expect(file.upload_completed_at).toEqual(created);
    // Age the session so later removal checks do not meet a live link.
    await fixtures.query("UPDATE public.upload_sessions SET created_at=created_at-interval '20 minutes',expires_at=expires_at-interval '20 minutes',completed_at=completed_at-interval '20 minutes' WHERE id=$1",[sessionId]);
    await expect(call('completeUpload',{params:{...p,revisionId:id},body:{session_id:sessionId}})).rejects.toMatchObject({status:409});
  });
  it('deduplicates concurrent submissions, charges quota once and leaves durable checks/outbox without a broker',async()=>{
    const key=crypto.randomUUID();const attempts=await Promise.all([1,2].map(()=>call('submitResource',{params:{id:resourceId},body:{idempotency_key:key,revision_id:revisionId}})));
    expect(attempts[0].submission_id).toBe(attempts[1].submission_id);
    expect((await call('getQuota')).used_today).toBe(1);
    expect((await getPool().query('SELECT id FROM public.file_check_jobs WHERE revision_id=$1',[revisionId])).rows).toHaveLength(1);
    expect((await getPool().query("SELECT id FROM public.event_outbox WHERE entity_id=$1 AND topic='resource.status_changed'",[resourceId])).rows).toHaveLength(1);
    await expect(call('removeDraftFile',{params:{id:resourceId,revisionId,fileId}})).rejects.toMatchObject({status:409});
    await expect(call('updateDraft',{params:{id:resourceId},body:{title:'Should reject'}})).rejects.toMatchObject({status:409});
    // Simulate the scanner's checked-file transaction, then finish the content job.
    await fixtureTx(async tx=>{
      await tx.query("UPDATE public.resource_files SET storage_state='clean',storage_container='resources',detected_format='pdf',sha256=$2,antivirus_result='clean',check_status='passed' WHERE id=$1",[fileId,'b'.repeat(64)]);
      await tx.query("UPDATE public.resource_revisions SET check_status='passed' WHERE id=$1",[revisionId]);
      await tx.query('SELECT app_private.queue_content_check($1)', [revisionId]);
      await tx.query("UPDATE public.file_check_jobs SET state='succeeded',completed_at=now() WHERE revision_id=$1", [revisionId]);
    });
    expect((await call('manageContribution',{params:{id:resourceId}})).status).toBe('processing');
    await fixtureTx(tx => finishContentCheck(tx, revisionId, 0.98));
  });
  it('flags an account at the limit, lets a moderator ask and only an administrator suspend',async()=>{
    const flagged=async(subject=adminId)=>(await call('flaggedAccounts',{},subject)).items;
    const limit=(value:number)=>call('patchSetting',{params:{key:'accounts.held_upload_limit'},body:{value,reason}},adminId);
    expect(await flagged()).toEqual([]);
    await limit(1);
    expect(await flagged()).toMatchObject([{id:otherId,held_uploads:1,held_upload_limit:1,report_count:0,has_pending_request:false,resources:[{id:resourceId,held:true,report_count:0}]}]);
    // Never listed to the account itself, and closed to students and to moderators of other programmes.
    expect(await flagged(otherId)).toEqual([]);
    await expect(flagged(fifth)).rejects.toMatchObject({status:403});
    await call('grantRole',{params:{id:fourth},body:{role_code:'moderator',reason}},adminId);
    const ask=()=>call('requestSuspension',{params:{id:otherId},body:{reason}},fourth);
    await expect(ask()).rejects.toMatchObject({status:403});
    await call('replaceScopes',{params:{id:fourth},body:{scopes:[{programme_id:id,admission_year:2026}],reason}},adminId);
    expect(await flagged(fourth)).toMatchObject([{id:otherId}]);
    const twice=await Promise.allSettled([ask(),ask()]);
    expect(twice.map(x=>x.status).sort()).toEqual(['fulfilled','rejected']);
    expect(twice.find(x=>x.status==='rejected')).toMatchObject({reason:{status:409,code:'conflict'}});
    expect(await flagged(fourth)).toMatchObject([{has_pending_request:true}]);
    // Asking changes nothing for the student.
    await call('getQuota');
    await expect(call('listSuspensionRequests',{},fourth)).rejects.toMatchObject({status:403});
    const waiting=async()=>(await call('listSuspensionRequests',{query:{status:'pending'}},adminId)).items as {id:string}[];
    expect(await waiting()).toMatchObject([{user_id:otherId,requested_by:fourth,held_uploads:1,report_count:0,status:'pending'}]);
    expect(await call('stats',{},adminId)).toMatchObject({pending_suspension_requests:1});
    const decide=(request:string,approve:boolean,subject=adminId)=>call('reviewSuspension',{params:{id:request},body:{approve,reason}},subject);
    const [first]=await waiting();
    // An administrator who is flagged cannot decide about themselves.
    await call('grantRole',{params:{id:otherId},body:{role_code:'administrator',reason}},adminId);
    await expect(decide(first.id,false,otherId)).rejects.toMatchObject({status:403});
    await call('revokeRole',{params:{id:otherId,role:'administrator'},body:{reason}},adminId);
    await expect(decide(first.id,true,fourth)).rejects.toMatchObject({status:403});
    expect(await decide(first.id,false)).toMatchObject({status:'rejected',reviewed_by:adminId});
    await expect(decide(first.id,true)).rejects.toMatchObject({status:409,code:'invalid_state'});
    // A decision starts the count again.
    expect(await flagged()).toEqual([]);
    await fixtures.query("UPDATE public.suspension_requests SET reviewed_at=now()-interval '1 day' WHERE id=$1",[first.id]);
    await ask();
    expect(await decide((await waiting())[0].id,true)).toMatchObject({status:'approved'});
    await expect(call('getQuota')).rejects.toMatchObject({status:403,code:'account_suspended'});
    expect(await flagged()).toEqual([]);
    await call('unsuspendUser',{params:{id:otherId},body:{reason}},adminId);
    await fixtures.query("UPDATE public.suspension_requests SET reviewed_at=now()-interval '1 day' WHERE user_id=$1",[otherId]);
    expect(await flagged()).toEqual([]);
    await call('getQuota');
    await call('revokeRole',{params:{id:fourth,role:'moderator'},body:{reason}},adminId);
    await limit(3);
  });
  it('checks nonself moderation previews, scope, queues, history and legal publication',async()=>{
    const queue = (await call('moderationQueue',{},adminId)).items;
    expect(queue).toMatchObject([{content_check:{flagged:true,action:'hold',text_score:0.98,image_score:0.05}}]);
    await expect(call('getResource',{params:{id:resourceId}},fifth)).rejects.toMatchObject({status:404});
    await expect(call('moderationDetail',{params:{id:resourceId}},fifth)).rejects.toMatchObject({status:403});
    expect(await call('manageContribution',{params:{id:resourceId}})).not.toHaveProperty('content_check');
    expect(await call('manageContribution',{params:{id:resourceId}})).toMatchObject({content_flags:['text']});
    expect((await call('listMyResources')).items).toMatchObject([{content_flags:['text']}]);
    // The uploader is also a reviewer: the item is listed for them and marked as their own.
    expect((await call('moderationQueue')).items).toMatchObject([{resource_id:resourceId,is_own_upload:true}]);
    expect(queue).toMatchObject([{is_own_upload:false}]);
    await expect(call('moderationDetail',{params:{id:resourceId}},fourth)).rejects.toMatchObject({status:403});
    const detail=await call('moderationDetail',{params:{id:resourceId}},adminId);expect(JSON.stringify(detail)).not.toContain('object_key');
    expect(detail.content_check).toMatchObject({flagged:true,action:'hold',text_score:0.98});
    await expect(call('reviewResource',{params:{id:resourceId},body:{decision:'changes_requested',reason}},adminId)).rejects.toHaveProperty('code','P0001');
    await expect(call('moderationPreview',{params:{id:resourceId,fileId}})).rejects.toMatchObject({status:403});
    vi.spyOn(storage,'signCleanGet').mockResolvedValue('http://127.0.0.1/synthetic-clean-get');
    await call('moderationPreview',{params:{id:resourceId,fileId}},adminId);
    expect((await getPool().query('SELECT id FROM public.resource_downloads WHERE file_id=$1',[fileId])).rows).toHaveLength(0);
    await expect(call('reviewResource',{params:{id:resourceId},body:{decision:'published'}})).rejects.toHaveProperty('code','42501');
    await call('grantRole',{params:{id:fourth},body:{role_code:'moderator',reason}},adminId);
    await call('replaceScopes',{params:{id:fourth},body:{scopes:[{programme_id:id,admission_year:2026}],reason}},adminId);
    await fixtures.query("UPDATE public.resources SET pending_since=now()-interval '73 hours' WHERE id=$1",[resourceId]);
    expect((await call('moderationQueue',{},fourth)).items).toHaveLength(0);expect((await call('escalated',{},adminId)).items).toHaveLength(1);
    await expect(call('moderationDetail',{params:{id:resourceId}},fourth)).rejects.toMatchObject({status:403});
    await expect(call('reviewResource',{params:{id:resourceId},body:{decision:'published'}},fourth)).rejects.toMatchObject({status:403});
    await call('revokeRole',{params:{id:fourth,role:'moderator'},body:{reason}},adminId);
    await call('reviewResource',{params:{id:resourceId},body:{decision:'published'}},adminId);
    await call('resourceHistory',{params:{id:resourceId}},adminId);
    await expect(call('reviewResource',{params:{id:resourceId},body:{decision:'rejected',reason}},adminId)).rejects.toHaveProperty('code','P0001');
  });
  it('hydrates published resources, search/suggestions and combined filters without storage disclosures',async()=>{
    expect(await call('getResource',{params:{id:resourceId}})).not.toHaveProperty('content_check');
    await call('relatedResources',{params:{id:resourceId}});
    for(const query of [{q:'Synthetic'},{q:'cs 101',programme_id:id,course_id:id,type_id:id,format:'pdf'},{},{sort:'helpful'},{sort:'newest'},{q:'nohits'},{q:'Synthetic',page:'2'}])await call('search',{query});
    expect((await call('search',{query:{q:'Synthetic'}})).items).toHaveLength(1);
    await call('suggestions',{query:{q:'Sy'}});expect((await call('suggestions',{query:{q:'S'}})).items).toEqual([]);
    const logCtx=await ctx();logCtx.settings={...settingDefaults,'search.log_empty':true};
    await search.search(logCtx,{params:{},query:{q:'zzzzxxxxqqqq',page:1,sort:'relevance'},body:undefined});
    expect((await getPool().query("SELECT query FROM public.search_no_results WHERE query='zzzzxxxxqqqq'")).rows).toHaveLength(1);
  });
  it('reports exact search totals and final full pages from the window count',async()=>{
    const ids:string[]=[];
    await fixtureTx(async tx=>{
      for(let n=0;n<21;n++){
        const r=(await tx.query("INSERT INTO public.resources(uploader_id,offering_id,resource_type_id,title) VALUES($1,$2,$2,'Paginationcasezz notes') RETURNING id",[fifth,id])).rows[0];ids.push(r.id);
        const v=(await tx.query("INSERT INTO public.resource_revisions(resource_id,revision_number,content_kind,link_url,sharing_rights_confirmed_at,check_status) VALUES($1,1,'link','https://example.test/notes',now(),'passed') RETURNING id",[r.id])).rows[0];
        await tx.query("UPDATE public.resources SET current_revision_id=$2,status='processing' WHERE id=$1",[r.id,v.id]);
        await tx.query('SELECT app_private.queue_content_check($1)', [v.id]);
        await finishContentCheck(tx, v.id, 0.05);
        await tx.query("UPDATE public.resources SET status='published' WHERE id=$1",[r.id]);
      }
    });
    const first=await call('search',{query:{q:'Paginationcasezz'}});expect(first.items).toHaveLength(20);expect(first.pagination).toMatchObject({has_more:true,total:21});
    const second=await call('search',{query:{q:'Paginationcasezz',page:'2'}});expect(second.items).toHaveLength(1);expect(second.pagination).toMatchObject({has_more:false,total:21});
    await getPool().query('DELETE FROM public.resources WHERE id=$1',[ids.pop()]);
    const exact=await call('search',{query:{q:'Paginationcasezz'}});expect(exact.items).toHaveLength(20);expect(exact.pagination).toMatchObject({has_more:false,total:20});
    await getPool().query('DELETE FROM public.resources WHERE id=ANY($1::uuid[])',[ids]);
  });
  it('makes votes/bookmarks idempotent, counts signed downloads and atomically hides on distinct reports',async()=>{
    const p={id:resourceId};for(const name of ['addBookmark','addBookmark','addHelpful','addHelpful','removeHelpful','addHelpful'] as const)await call(name,{params:p},fourth);
    expect((await call('listBookmarks',{},fourth)).items).toHaveLength(1);
    await call('downloadURL',{params:{...p,fileId},body:{disposition:'inline'}},fourth);
    await expect(call('reportResource',{params:p,body:{category:'duplicate'}})).rejects.toMatchObject({status:403,code:'own_resource'});
    await call('reportResource',{params:p,body:{category:'duplicate'}},fourth);
    await expect(call('reportResource',{params:p,body:{category:'duplicate'}},fourth)).rejects.toMatchObject({code:'duplicate_report'});
    await call('reportResource',{params:p,body:{category:'other',details:'Synthetic report'}},fifth);
    expect((await call('reportResource',{params:p,body:{category:'copyright'}},adminId)).auto_hidden).toBe(true);
    await expect(call('getResource',{params:p})).rejects.toMatchObject({status:404});
    expect((await call('search',{query:{q:'Synthetic'}})).items).toEqual([]);
    expect((await call('listBookmarks',{},fourth)).items).toEqual([]);
    await call('removeBookmark',{params:p},fourth);expect((await call('removeHelpful',{params:p},fourth)).helpful_count).toBe(0);
    await expect(call('downloadURL',{params:{...p,fileId},body:{}},fourth)).rejects.toMatchObject({status:404});
    await call('hiddenResources',{},adminId);
    const reported=(await call('listReports',{},adminId)).items as Record<string,unknown>[];
    expect(reported).toMatchObject([{resource_id:resourceId,status:'hidden',report_count:3,programme_names:['Synthetic programme'],latest_reasons:[{category:'copyright'},{category:'other',details:'Synthetic report'},{category:'duplicate'}]}]);
    expect((await call('listReports',{query:{programme_id:id}},adminId)).items).toHaveLength(1);
    expect((await call('listReports',{query:{programme_id:fourth}},adminId)).items).toHaveLength(0);
    expect((await call('listReports')).items).toHaveLength(0);
    await expect(call('listReports',{},fourth)).rejects.toMatchObject({status:403});
    const dismissal={params:{resourceId},body:{reason:'Synthetic dismissal after review'}};
    await expect(call('dismissReports',dismissal)).rejects.toMatchObject({status:403});
    await expect(call('dismissReports',dismissal,fourth)).rejects.toMatchObject({status:403});
    expect(await call('dismissReports',dismissal,adminId)).toEqual({resource_id:resourceId,dismissed_count:3});
    expect((await call('listReports',{},adminId)).items).toHaveLength(0);
    await expect(call('dismissReports',dismissal,adminId)).rejects.toMatchObject({status:409,code:'invalid_state'});
    expect((await getPool().query("SELECT reason,details->>'dismissed_count' AS n FROM public.audit_log WHERE entity_id=$1 AND action='reports_dismissed'",[resourceId])).rows).toEqual([{reason:'Synthetic dismissal after review',n:'3'}]);
    expect((await getPool().query('SELECT count(*)::int AS n FROM public.resource_reports WHERE resource_id=$1 AND resolved_by=$2',[resourceId,adminId])).rows[0].n).toBe(3);
  });
  it('keeps notification payloads private and implements inbox/read/preferences/follows ownership',async()=>{
    const event=(await getPool().query("SELECT id FROM public.event_outbox WHERE entity_id=$1 AND topic='resource.status_changed' ORDER BY created_at DESC LIMIT 1",[resourceId])).rows[0];
    const n=(await fixtures.query("INSERT INTO public.notifications(user_id,event_id,kind) VALUES($1,$2,'status') RETURNING id",[fourth,event.id])).rows[0];
    const inbox=await call('notifications',{},fourth);expect(JSON.stringify(inbox)).not.toContain('Synthetic resource notes');
    expect((await call('unreadCount',{},fourth)).unread_count).toBe(1);
    await expect(call('readNotification',{params:{id:n.id}},fifth)).rejects.toMatchObject({status:404});
    await call('readNotification',{params:{id:n.id}},fourth);await call('readNotification',{params:{id:n.id}},fourth);
    await call('readAllNotifications',{},fourth);await call('getPreferences',{},fourth);await call('putPreferences',{body:{email_enabled:false}},fourth);
    await call('follow',{params:{id}},fourth);await call('follow',{params:{id}},fourth);await call('listFollows',{},fourth);await call('unfollow',{params:{id}},fourth);
  });
  it('runs all catalogue administration writes with audit, strict SQL names and normalized generated columns',async()=>{
    const campus=await call('createAdminCampus',{body:{code:'FEAT',name:'Feature campus',city:'Test',reason}},adminId);await call('updateAdminCampus',{params:{id:campus.id as string},body:{location:'Test location',reason}},adminId);
    const school=await call('createAdminSchool',{body:{campus_id:campus.id,name:'Feature school',abbreviation:'FEAT',reason}},adminId);await call('updateAdminSchool',{params:{id:school.id as string},body:{name:'Updated school',reason}},adminId);
    const programme=await call('createAdminProgramme',{body:{school_id:school.id,name:'Feature degree',duration_years:4,reason}},adminId);await call('updateAdminProgramme',{params:{id:programme.id as string},body:{duration_years:5,reason}},adminId);
    const course=await call('createAdminCourse',{body:{school_id:school.id,code:'FEAT-101',title:'Feature course',reason}},adminId);await call('updateAdminCourse',{params:{id:course.id as string},body:{code:'FEAT 102',reason}},adminId);
    const instructor=await call('createAdminInstructor',{body:{name:'Feature teacher',school_ids:[school.id],reason}},adminId);await call('updateAdminInstructor',{params:{id:instructor.id as string},body:{description:null,reason}},adminId);
    const type=await call('createAdminResourceType',{body:{name:'Feature type',reason}},adminId);await call('updateAdminResourceType',{params:{id:type.id as string},body:{description:null,reason}},adminId);
    const domain=await call('createAdminAllowedDomain',{body:{domain:'features.example.test',school_id:school.id,reason}},adminId);await call('updateAdminAllowedDomain',{params:{id:domain.id as string},body:{clear_school:true,is_active:false,reason}},adminId);await call('adminDomains',{},adminId);
    const tag=await call('createAdminTag',{body:{name:'Feature tag',reason}},adminId);await call('updateAdminTag',{params:{id:tag.id as string},body:{is_active:false,reason}},adminId);
    const cp={id:course.id as string},ip={id:instructor.id as string};
    await call('linkCoursesProgrammes',{params:cp,body:{programme_id:programme.id,reason}},adminId);await call('linkCoursesProgrammes',{params:cp,body:{programme_id:programme.id,reason}},adminId);
    // Approved catalogue design permits explicit shared-course links across schools.
    await call('linkCoursesProgrammes',{params:cp,body:{programme_id:id,reason}},adminId);
    expect((await getPool().query('SELECT app_private.can_moderate_course($1,$2) AS allowed',[otherId,course.id])).rows[0].allowed).toBe(true);
    await call('unlinkCoursesProgrammes',{params:{...cp,programmeId:id},body:{reason}},adminId);
    expect((await getPool().query('SELECT app_private.can_moderate_course($1,$2) AS allowed',[otherId,course.id])).rows[0].allowed).toBe(false);
    await expect(call('linkCoursesProgrammes',{params:cp,body:{programme_id:crypto.randomUUID(),reason}},adminId)).rejects.toMatchObject({status:422});
    const alias=await call('linkCoursesAliases',{params:cp,body:{alias:'Feature alias',reason}},adminId);await call('linkCoursesAliases',{params:cp,body:{alias:'Feature alias',reason}},adminId);await call('unlinkCoursesAliases',{params:{...cp,aliasId:alias.id as string},body:{reason}},adminId);
    await call('unlinkCoursesProgrammes',{params:{...cp,programmeId:programme.id as string},body:{reason}},adminId);
    await call('linkInstructorsSchools',{params:ip,body:{school_id:id,reason}},adminId);await call('unlinkInstructorsSchools',{params:{...ip,schoolId:id},body:{reason}},adminId);
    const term=await call('createTerm',{body:{season:'Winter',year:2027,reason}},adminId);
    const source=await call('createOffering',{body:{course_id:course.id,reason}},adminId),target=await call('createOffering',{body:{course_id:course.id,term_id:term.id,instructor_id:instructor.id,reason}},adminId);
    await call('mergeOfferings',{body:{source_offering_id:source.id,target_offering_id:target.id,reason}},adminId);
  });
  it('refuses the second of two saves made from the same opened entry',async()=>{
    const row=async(list:OperationId,find:string)=>{const {items}=await call(list,{query:{per_page:'100',...(!['adminDomains','listTerms'].includes(list)&&{include_inactive:'true'})}},adminId) as {items:Record<string,unknown>[]};const found=items.find(i=>i.id===find);if(!found)throw new Error(`${list} misses ${find}`);return found;};
    const campus=await call('createAdminCampus',{body:{code:'STALE',name:'Stale campus',city:'Test',reason}},adminId);
    const school=await call('createAdminSchool',{body:{campus_id:campus.id,name:'Stale school',abbreviation:'STALE',reason}},adminId);
    const programme=await call('createAdminProgramme',{body:{school_id:school.id,name:'Stale degree',duration_years:4,reason}},adminId);
    const course=await call('createAdminCourse',{body:{school_id:school.id,code:'STALE-101',title:'Stale course',reason}},adminId);
    const instructor=await call('createAdminInstructor',{body:{name:'Stale teacher',school_ids:[school.id],reason}},adminId);
    const type=await call('createAdminResourceType',{body:{name:'Stale type',reason}},adminId);
    const tag=await call('createAdminTag',{body:{name:'stale tag',reason}},adminId);
    const domain=await call('createAdminAllowedDomain',{body:{domain:'stale.example.test',school_id:school.id,reason}},adminId);
    const term=await call('createTerm',{body:{season:'Winter',year:2039,reason}},adminId);
    const offering=await call('createOffering',{body:{course_id:course.id,reason}},adminId);
    // Same lists and fields as the admin screens: what they show must match what the save compares.
    const cases:[OperationId,OperationId,Record<string,unknown>,string[],Record<string,unknown>,Record<string,unknown>][]=[
      ['listCampuses','updateAdminCampus',campus,['name','city','location'],{city:'First'},{location:'Second'}],
      ['listSchools','updateAdminSchool',school,['name','abbreviation'],{name:'First school'},{abbreviation:'SECOND'}],
      ['listProgrammes','updateAdminProgramme',programme,['name','duration_years'],{duration_years:5},{name:'Second degree'}],
      ['listCourses','updateAdminCourse',course,['code','title'],{title:'First title'},{code:'STALE-102'}],
      ['listInstructors','updateAdminInstructor',instructor,['name','description'],{name:'First teacher'},{description:'Second'}],
      ['listResourceTypes','updateAdminResourceType',type,['name','description'],{name:'First type'},{description:'Second'}],
      ['listTags','updateAdminTag',tag,['name'],{name:'first tag'},{name:'second tag'}],
      ['listTags','updateAdminTag',tag,['is_active'],{is_active:false},{is_active:false}],
      ['adminDomains','updateAdminAllowedDomain',domain,['school_id'],{clear_school:true},{school_id:id}],
      ['listTerms','updateTerm',term,['season','year'],{year:2040},{season:'Fall'}],
      ['listOfferings','updateOffering',offering,['term_id','instructor_id'],{term_id:term.id},{instructor_id:instructor.id}],
    ];
    for(const [list,update,entry,fields,first,second] of cases){
      const params={id:entry.id as string},shown=await row(list,params.id);
      const expected=Object.fromEntries(fields.map(field=>[field,shown[field]??null]));
      const race=await Promise.allSettled([first,second].map(change=>call(update,{params,body:{...change,expected,reason}},adminId)));
      expect(race.filter(r=>r.status==='fulfilled'),update).toHaveLength(1);
      expect(race.find(r=>r.status==='rejected'),update).toMatchObject({reason:{status:409,code:'stale_edit'}});
      // Opening it again shows the other save, and that version can be edited.
      const latest=await row(list,params.id);
      await call(update,{params,body:{...(list==='adminDomains'?{is_active:false}:first),expected:Object.fromEntries(fields.map(field=>[field,latest[field]??null])),reason}},adminId);
    }
    await expect(call('updateAdminCourse',{params:{id:course.id as string},body:{title:'X',expected:{unknown:1},reason}},adminId)).rejects.toMatchObject({status:422});

    const grant=(module:string,can_edit=false)=>({module,can_view:true,can_edit,can_remove:false});
    const role=await call('createRole',{body:{name:'Stale role',permissions:[grant('review'),grant('browse')],reason}},adminId);
    // A role's audit id is a hash, not a versioned uuid. The audit log has to show it.
    const entity=roleAuditId('stale-role');expect(schemas.getResource.params.safeParse({id:entity}).success).toBe(false);
    expect((await call('auditLogs',{query:{entity_type:'role',entity_id:entity}},adminId)).items).toMatchObject([{action:'created',entity_id:entity}]);
    const opened={name:'Stale role',description:null,permissions:[grant('browse'),grant('review')]};
    await call('updateRole',{params:{code:role.code as string},body:{permissions:[grant('review',true)],expected:opened,reason}},adminId);
    await expect(call('updateRole',{params:{code:role.code as string},body:{name:'Other name',expected:opened,reason}},adminId)).rejects.toMatchObject({status:409,code:'stale_edit'});

    const limit=async()=>((await call('listSettings',{},adminId)).items as {key:string;value:unknown}[]).find(s=>s.key==='search.helpful_cap')!.value as number;
    const value=await limit(),params={key:'search.helpful_cap'};
    await call('patchSetting',{params,body:{value:value+1,expected:{value},reason}},adminId);
    await expect(call('patchSetting',{params,body:{value:value+2,expected:{value},reason}},adminId)).rejects.toMatchObject({status:409,code:'stale_edit'});
    expect(await limit()).toBe(value+1);await call('patchSetting',{params,body:{value,reason}},adminId);

    const before=(await getPool().query('SELECT programme_id,admission_year FROM public.moderator_scopes WHERE user_id=$1',[otherId])).rows;
    await expect(call('replaceScopes',{params:{id:otherId},body:{scopes:[],expected:{scopes:[]},reason}},adminId)).rejects.toMatchObject({status:409,code:'stale_edit'});
    await call('replaceScopes',{params:{id:otherId},body:{scopes:before,expected:{scopes:before},reason}},adminId);
  });
  it('protects the last active administrator, replaces scopes, handles suspension and support with audits',async()=>{
    await expect(call('suspendUser',{params:{id:adminId},body:{reason}},adminId)).rejects.toMatchObject({code:'last_active_administrator'});
    await expect(call('revokeRole',{params:{id:adminId,role:'administrator'},body:{reason}},adminId)).rejects.toMatchObject({code:'last_active_administrator'});
    await call('grantRole',{params:{id:fourth},body:{role_code:'administrator',reason}},adminId);
    const race=await Promise.allSettled([call('suspendUser',{params:{id:adminId},body:{reason}},fourth),call('suspendUser',{params:{id:fourth},body:{reason}},adminId)]);
    expect(race.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    const survivor=(await getPool().query("SELECT p.id FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE r.role_code='administrator' AND app_private.is_active_student(p.id)")).rows[0].id;
    const suspended=survivor===adminId?fourth:adminId;
    await call('unsuspendUser',{params:{id:suspended},body:{reason}},survivor);
    await call('revokeRole',{params:{id:fourth,role:'administrator'},body:{reason}},adminId);
    await call('adminUsers',{query:{q:'Synthetic',role:'student',is_suspended:'false',programme_id:id}},adminId);
    await call('grantRole',{params:{id:fourth},body:{role_code:'moderator',reason}},adminId);
    await call('replaceScopes',{params:{id:fourth},body:{scopes:[{programme_id:id,admission_year:2026}],reason}},adminId);
    await call('revokeRole',{params:{id:fourth,role:'moderator'},body:{reason}},adminId);
    await call('suspendUser',{params:{id:fourth},body:{reason}},adminId);
    await expect(call('getQuota',{},fourth)).rejects.toMatchObject({code:'account_suspended'});
    await call('unsuspendUser',{params:{id:fourth},body:{reason}},adminId);
    const support=(await getPool().query("INSERT INTO public.support_requests(user_id,category,reason) VALUES($1,'feedback','Synthetic') RETURNING id",[fourth])).rows[0];
    await call('adminSupport',{},adminId);await call('reviewSupport',{params:{id:support.id},body:{approve:true,reason}},adminId);
    await expect(call('reviewSupport',{params:{id:support.id},body:{approve:true,reason}},adminId)).rejects.toHaveProperty('code','P0001');
    await call('auditLogs',{query:{entity_type:'user',entity_id:fourth,actor_id:adminId}},adminId);await call('noResultQueries',{},adminId);await call('stats',{},adminId);await call('escalated',{},adminId);
  });
  it('keeps published content while preparing replacements and rechecks without charging quota again',async()=>{
    await call('reviewResource',{params:{id:resourceId},body:{decision:'published'}},adminId);
    const next=await call('createRevision',{params:{id:resourceId},body:{content_kind:'link',link_url:'https://example.test/replacement',confirm_sharing_rights:true}});
    const before=await call('manageContribution',{params:{id:resourceId}});expect(before.current_revision_id).toBe(revisionId);expect(before.status).toBe('published');
    const edited=await call('editMetadata',{params:{id:resourceId},body:{title:'Synthetic replacement notes',tag_ids:[]}});
    expect(edited.status).toBe('processing');
    await expect(call('getResource',{params:{id:resourceId}})).rejects.toMatchObject({status:404});
    await fixtureTx(tx => finishContentCheck(tx, revisionId, 0.05));
    await call('reviewResource',{params:{id:resourceId},body:{decision:'published'}},adminId);
    const quota=(await call('getQuota')).used_today;
    await call('submitResource',{params:{id:resourceId},body:{idempotency_key:crypto.randomUUID(),revision_id:next.id}});expect((await call('getQuota')).used_today).toBe(quota);
    await fixtureTx(async tx=>{await tx.query("UPDATE public.resource_revisions SET check_status='passed' WHERE id=$1",[next.id]);await tx.query('SELECT app_private.queue_content_check($1)', [next.id]);await finishContentCheck(tx, next.id as string, 0.05);});
    await call('reviewResource',{params:{id:resourceId},body:{decision:'published'}},adminId);
    await expect(call('downloadURL',{params:{id:resourceId,fileId},body:{}})).rejects.toMatchObject({status:404});
    const published=await call('getResource',{params:{id:resourceId}});expect(published.content_kind).toBe('link');expect(published.files).toEqual([]);
    await call('reviewResource',{params:{id:resourceId},body:{decision:'archived',reason}},adminId);
    await expect(call('getResource',{params:{id:resourceId}})).rejects.toMatchObject({status:404});
    expect((await call('hiddenResources',{},adminId)).items).toEqual(expect.arrayContaining([expect.objectContaining({id:resourceId,status:'archived'})]));
    // Only an administrator who is not the uploader can restore, and archived goes back to published only.
    await expect(call('reviewResource',{params:{id:resourceId},body:{decision:'published'}})).rejects.toHaveProperty('code','42501');
    await expect(call('reviewResource',{params:{id:resourceId},body:{decision:'hidden',reason}},adminId)).rejects.toHaveProperty('code','P0001');
    await call('reviewResource',{params:{id:resourceId},body:{decision:'published'}},adminId);
    expect((await call('getResource',{params:{id:resourceId}})).title).toBe(published.title);
    await call('reviewResource',{params:{id:resourceId},body:{decision:'hidden',reason}},adminId);
  });
  it('requires approved and selected catalogue choices and rolls back quota failures',async()=>{
    const r=await call('createDraft',{body:{title:'Synthetic pending choices',offering_id:id,resource_type_id:id}}),rid=r.id as string;
    const v=await call('createRevision',{params:{id:rid},body:{content_kind:'link',link_url:'https://example.test/choices',confirm_sharing_rights:true}});
    const q=(await getPool().query("INSERT INTO public.catalogue_requests(requester_id,programme_id,resource_id,kind,proposed_name) VALUES($1,$2,$3,'resource_type','Synthetic choice') RETURNING id",[otherId,id,rid])).rows[0];
    const submit={params:{id:rid},body:{idempotency_key:crypto.randomUUID(),revision_id:v.id}};
    await expect(call('submitResource',submit)).rejects.toMatchObject({code:'unresolved_catalogue_choice'});
    await getPool().query("UPDATE public.catalogue_requests SET status='approved',resolved_resource_type_id=$2,reviewed_by=$3,reviewed_at=now(),review_reason=$4 WHERE id=$1",[q.id,id,adminId,reason]);
    const day=(await call('getQuota')).upload_date;
    await getPool().query('UPDATE public.upload_daily_usage SET submission_count=15 WHERE user_id=$1 AND upload_date=$2',[otherId,day]);
    await expect(call('submitResource',submit)).rejects.toHaveProperty('code','P0001');
    expect((await call('manageContribution',{params:{id:rid}})).status).toBe('draft');expect((await call('getQuota')).used_today).toBe(15);
    await call('deleteDraft',{params:{id:rid}});
  });
  it('deletes objects before permanent removal, preserves audit/outbox and clears relational children',async()=>{
    const remove=vi.spyOn(storage,'deleteObject').mockRejectedValueOnce(new Error('Synthetic outage'));
    await expect(call('removeResource',{params:{id:resourceId},body:{reason}},adminId)).rejects.toThrow('Synthetic outage');
    expect((await getPool().query('SELECT id FROM public.resources WHERE id=$1',[resourceId])).rows).toHaveLength(1);
    remove.mockResolvedValue();await call('removeResource',{params:{id:resourceId},body:{reason}},adminId);
    expect((await getPool().query('SELECT id FROM public.resource_files WHERE id=$1',[fileId])).rows).toHaveLength(0);
    expect((await getPool().query("SELECT id FROM public.audit_log WHERE entity_id=$1 AND action='removed'",[resourceId])).rows).toHaveLength(1);
    expect((await getPool().query('SELECT id FROM public.event_outbox WHERE entity_id=$1',[resourceId])).rows.length).toBeGreaterThan(0);
    vi.restoreAllMocks();
  });
});
