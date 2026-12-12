import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parse, stringify } from 'yaml';
import SwaggerParser from '@apidevtools/swagger-parser';
import { getOpenApiDocument } from '@/lib/openapi';
import { endpoints } from '@/lib/endpoint-manifest';
import { schemas, type OperationId } from '@/lib/validation';

const directory = '../docs/api';
type Shape = { $ref?: string; type?: string | string[]; default?: unknown; const?: unknown; enum?: unknown[]; anyOf?: Shape[]; oneOf?: Shape[]; properties?: Record<string, Shape>; items?: Shape; format?: string; minimum?: number; minLength?: number };
const uuid = 'eeeeeeee-1111-4111-8111-111111111111';
const values: Record<string, unknown> = {
  email: '{{email}}', email_to: '{{email}}', password: '{{password}}', refresh_token: '{{refresh_token}}', token_hash: '{{token_hash}}',
  redirect_origin: 'http://127.0.0.1:3001', code_challenge: 'A'.repeat(43),
  title: 'Synthetic calculus notes', display_name: 'Synthetic Student', name: 'Synthetic catalogue entry',
  code: 'TEST101', abbreviation: 'TEST', domain: 'example.test', city: 'Synthetic city',
  reason: 'Synthetic example for local development', proposed_name: 'Synthetic course',
  original_name: 'sample.pdf', content_type: 'application/pdf', byte_size: 1024,
  admission_year: 2026, year: 2026, requested_year: 2025, duration_years: 4,
  link_url: 'https://example.test/notes', confirm_sharing_rights: true,
  source_offering_id: uuid, target_offering_id: 'eeeeeeee-2222-4222-8222-222222222222',
};
function sample(s: Shape, key = ''): unknown {
  if (Object.hasOwn(values, key)) return values[key];
  if (s.default !== undefined) return s.default;
  if (s.const !== undefined) return s.const;
  if (s.enum) return s.enum[0];
  if (s.anyOf || s.oneOf) return sample((s.anyOf || s.oneOf)![0], key);
  if (s.type === 'object' || s.properties) return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k,v])=>[k,sample(v,k)]));
  if (s.type === 'array') return [];
  if (s.type === 'boolean') return true;
  if (s.type === 'integer' || s.type === 'number') return Math.max(s.minimum ?? 1,1);
  if (s.format === 'uuid') return uuid;
  return 'Synthetic example';
}
const replacements: Record<string,string> = {oauth_code:'synthetic-oauth-code',code_verifier:'a'.repeat(43),email:'student@example.test',new_email:'updated@example.test',password:'Synthetic123',new_password:'Updated123',nonce:'123456',refresh_token:'synthetic-refresh-token',token_hash:'synthetic-token-hash'};
function resolve(value: unknown): unknown { return JSON.parse(JSON.stringify(value).replace(/\{\{(\w+)\}\}/g,(_,k)=>replacements[k] ?? uuid)); }
function artifacts() {
  const document = getOpenApiDocument();
  const variables = new Map<string,string>([['base_url','http://127.0.0.1:8000'],['access_token',''],['refresh_token',''],['email','student@example.test'],['new_email','updated@example.test'],['password',''],['new_password',''],['nonce',''],['token_hash','']]);
  const groups = new Map<string,unknown[]>();
  for (const endpoint of endpoints) {
    const op = document.paths![endpoint.path]![endpoint.method.toLowerCase() as 'get']!;
    const operationSchema = schemas[endpoint.operationId as OperationId];
    const media = op.requestBody && 'content' in op.requestBody ? op.requestBody.content['application/json'] : undefined;
    let body = media ? sample(media.schema as Shape) as Record<string,unknown> : undefined;
    if (endpoint.operationId === 'patchSetting' && media?.examples?.daily_limit && 'value' in media.examples.daily_limit) {
      body = media.examples.daily_limit.value as Record<string,unknown>;
    }
    if (endpoint.operationId === 'reviewCatalogueRequest') body = {decision:'pending_admin',reason:values.reason};
    if (endpoint.operationId === 'updateAdminAllowedDomain') body = {is_active:true,reason:values.reason};
    if (endpoint.operationId === 'createSupport') body = {category:'school_change',requested_school_id:'{{schoolId}}',reason:'Transferred to the requested school'};
    if (endpoint.operationId === 'createRevision') body = {content_kind:'link',link_url:values.link_url,confirm_sharing_rights:true};
    if (endpoint.operationId === 'createDraft') body = {title:values.title,offering:{course_id:uuid,term_id:uuid,instructor_id:uuid},resource_type_id:uuid,tag_ids:[]};
    if (endpoint.operationId === 'updateDraft') delete body!.offering_id;
    if (endpoint.operationId === 'beforeUserCreated') body = {user:{id:uuid,email:values.email}};
    if (endpoint.operationId === 'requestEmailChange') body = {email:'{{new_email}}'};
    if (endpoint.operationId === 'finishAzureOAuth') body = {code:'{{oauth_code}}',code_verifier:'{{code_verifier}}'};
    if (endpoint.operationId === 'changePassword') body = {password:'{{new_password}}'};
    if (endpoint.operationId === 'createTag') body = {name:'past paper'};
    if (endpoint.operationId === 'grantRole') body = {role_code:'moderator',reason:values.reason};
    if (endpoint.operationId === 'createRole') body = {name:'Study lead',description:'Keeps the course catalogue tidy',permissions:[{module:'catalogue',can_view:true,can_edit:true,can_remove:false}],reason:values.reason};
    if (endpoint.operationId === 'updateRole') body = {permissions:[{module:'catalogue',can_view:true,can_edit:false,can_remove:false}],reason:values.reason};
    if (endpoint.operationId === 'createAvatarUploadURL') body = {content_type:'image/png',byte_size:1024};
    if (endpoint.operationId === 'setAvatar') body = {upload_key:`${uuid}/eeeeeeee-2222-4222-8222-222222222222`};
    if (body) { expect(operationSchema.body.safeParse(resolve(body)).success, `${endpoint.operationId} body: ${JSON.stringify(body)}`).toBe(true); if (!media!.examples) media!.example = resolve(body); }
    for (const example of Object.values(media?.examples ?? {})) {
      if ('value' in example) expect(operationSchema.body.safeParse(example.value).success, `${endpoint.operationId} named example`).toBe(true);
    }
    const query = (op.parameters ?? []).filter(p=>'in' in p && p.in==='query').map(p=>{
      if (!('name' in p)) throw new Error('Unexpected parameter ref');
      const value = p.name==='page'?'1':p.name==='per_page'?'20':p.name==='q'?'calculus':String(sample(p.schema as Shape,p.name));
      return {key:p.name,value,disabled:!p.required};
    });
    expect(operationSchema.query.safeParse(Object.fromEntries(query.filter(q=>!q.disabled).map(q=>[q.key,q.value]))).success, `${endpoint.operationId} query`).toBe(true);
    const urlPath = endpoint.path.replace(/\{(\w+)\}/g,(_,name)=>{ variables.set(name,name==='role'?'moderator':name==='code'?'study-lead':name==='key'?'uploads.daily_limit':uuid);return `{{${name}}}`; });
    const privateRoute = ['Hook','Internal'].includes(endpoint.guard);
    const request = {
      method:endpoint.method,
      auth: {type:['Public','Hook','Internal'].includes(endpoint.guard)?'noauth':'bearer',...(!['Public','Hook','Internal'].includes(endpoint.guard)?{bearer:[{key:'token',value:'{{access_token}}',type:'string'}]}:{})},
      header:[...(body?[{key:'Content-Type',value:'application/json'}]:[]),...(endpoint.guard==='Hook'?['webhook-id','webhook-timestamp','webhook-signature'].map(key=>({key,value:`{{${key.replaceAll('-','_')}}}`})):[])],
      url:{raw:`{{base_url}}${urlPath}${query.length?'?'+query.filter(q=>!q.disabled).map(q=>`${q.key}=${q.value}`).join('&'):''}`,host:['{{base_url}}'],path:urlPath.slice(1).split('/'),query},
      ...(body?{body:{mode:'raw',raw:JSON.stringify(body,null,2),options:{raw:{language:'json'}}}}:{}),
      description:`${op.description}\nSuccess: ${endpoint.status}. ${privateRoute?'Private server call only. Kong returns 404; do not expose Next or Auth hook secrets to a client.':'Replace UUID variables with records from your local database. See API_GUIDE.md.'}`,
    };
    const event = ['login','verifyEmail','refreshSession','finishAzureOAuth'].includes(endpoint.operationId)?[{listen:'test',script:{type:'text/javascript',exec:[`if (pm.response.code === 200) { const body = pm.response.json(); if (body.access_token && body.refresh_token) { pm.collectionVariables.set('access_token', body.access_token); pm.collectionVariables.set('refresh_token', body.refresh_token); } }`]}}]:[];
    const group=privateRoute?'Private server operations':endpoint.path.split('/')[3];
    if(!groups.has(group))groups.set(group,[]);
    const serverResponse = op.responses?.[endpoint.status];
    if (!serverResponse) throw new Error(`Missing success response for ${endpoint.operationId}`);
    const responseMedia = 'content' in serverResponse ? serverResponse.content?.['application/json'] : undefined;
    const response = Object.values(responseMedia?.examples ?? {}).flatMap(example => {
      if (!example || typeof example !== 'object' || !('value' in example)) return [];
      expect(operationSchema.responses[endpoint.status].safeParse(example.value).success, `${endpoint.operationId} response example`).toBe(true);
      return [{
        name:'summary' in example ? example.summary : 'Synthetic response',
        originalRequest:request,status:'OK',code:endpoint.status,
        header:[{key:'Content-Type',value:'application/json'}],body:JSON.stringify(example.value,null,2),
      }];
    });
    groups.get(group)!.push({name:endpoint.operationId,request,event,response});
    if (endpoint.operationId === 'verifyEmail') {
      for (const type of ['recovery','email_change','invite','magiclink']) {
        const callback = {type,token_hash:'{{token_hash}}',...(type === 'recovery' ? {password:'{{new_password}}'} : {})};
        expect(operationSchema.body.safeParse(resolve(callback)).success).toBe(true);
        const example = {...request,body:{...request.body,raw:JSON.stringify(callback,null,2)}};
        groups.get(group)!.push({name:`verifyEmail (${type})`,request:example,event,response:[]});
      }
    }
  }
  groups.get('docs')!.push({name:'Swagger short alias',request:{method:'GET',auth:{type:'noauth'},url:'{{base_url}}/api/docs'},response:[]});
  for (const key of ['webhook_id','webhook_timestamp','webhook_signature','upload_url','oauth_code','code_verifier']) variables.set(key,'');
  groups.set('Direct signed storage upload',[{name:'PUT file bytes to signed URL',request:{method:'PUT',auth:{type:'noauth'},header:[{key:'Content-Type',value:'application/pdf'}],url:'{{upload_url}}',body:{mode:'file',file:{src:''}},description:'Copy upload.url from uploadURL into upload_url. Select the actual sample.pdf file (1024 bytes if using the example metadata), and replace headers with exactly upload.headers. Never send the API bearer token to storage. Perform before expiry; call completeUpload after expiry plus one second.'},response:[]}]);
  const collection={info:{name:'NustVerse API',description:`Local development examples for all ${endpoints.length} canonical operations, /api/docs and direct signed PUT. Includes saved synthetic settings and reviewer queue responses. Run individual requests as described in API_GUIDE.md. Private operations are blocked at Kong. Set password locally and keep tokens out of exports.`,schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},variable:[...variables].map(([key,value])=>({key,value,type:'string'})),item:[...groups].map(([name,item])=>({name,item}))};
  return {document,collection};
}
describe('frontend handoff artifacts',()=>{
  it('validates OpenAPI 3.1 and keeps YAML/Postman/examples aligned with implemented schemas',async()=>{
    const {document,collection}=artifacts();
    // Parser performs local structural and reference validation. External resolution is disabled.
    await SwaggerParser.validate(JSON.parse(JSON.stringify(document)),{resolve:{external:false}});
    const yaml=stringify(document,{lineWidth:120});
    const json=JSON.stringify(collection,null,2)+'\n';
    const table=['| Method | Endpoint | Operation | Guard | SRS features |','| --- | --- | --- | --- | --- |',...endpoints.map(e=>`| ${e.method} | \`${e.path}\` | ${e.operationId} | ${e.guard} | ${e.srs} |`),'| GET | `/api/docs` | Swagger alias | Public | MNT1-3 |'].join('\n')+'\n';
    const guidePath=`${directory}/API_GUIDE.md`;
    const guide=readFileSync(guidePath,'utf8');
    if(process.env.WRITE_API_DOCS==='1') writeFileSync(guidePath,guide.split('<!-- ENDPOINT_TABLE -->')[0]+'<!-- ENDPOINT_TABLE -->\n'+table);
    expect(readFileSync(guidePath,'utf8').split('<!-- ENDPOINT_TABLE -->\n')[1]).toBe(table);
    if(process.env.WRITE_API_DOCS==='1') {mkdirSync(directory,{recursive:true});writeFileSync(`${directory}/openapi.yaml`,yaml);writeFileSync(`${directory}/NustVerse.postman_collection.json`,json);}
    expect(parse(readFileSync(`${directory}/openapi.yaml`,'utf8'))).toEqual(document);
    expect(JSON.parse(readFileSync(`${directory}/NustVerse.postman_collection.json`,'utf8'))).toEqual(collection);
    expect(collection.item.flatMap(g=>g.item)).toHaveLength(139);
  });
});
