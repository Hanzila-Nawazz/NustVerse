import 'server-only';
import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { endpoints } from './endpoint-manifest';
import { z } from 'zod';
import { schemas, errorSchema, type OperationId } from './validation';
export const registry = new OpenAPIRegistry();
const gatewayError = z.object({message:z.string()});
const guardNotes: Record<string,string> = {
  Token:'Valid JWT; profile and verification may be incomplete.',
  Verified:'Verified email and active account. Complete profile is not required.',
  Student:'Verified email, active account, complete academic profile and student role.',
  Owner:'Student requirements plus ownership and resource/revision/file lineage.',
  Reviewer:'Student requirements plus administrator role or a current scoped moderator appointment. Resource scope is checked per operation; self-approval is forbidden.',
  Admin:'Student requirements plus administrator role.',
  Appeal:'Verified email and an existing profile; suspended accounts may use support intake.',
};
const operationNotes: Record<string,string> = {
  editMetadata:'Editing published title or description returns the resource to processing for content checks and review. Tag-only edits stay published.',
  moderationQueue:'Content check scores are optional and visible to eligible reviewers. A flagged item is held in pending_review with action hold until a reviewer approves or rejects it.',
  escalated:'Includes the same content check result as the moderator queue, for administrators reviewing escalated items.',
  moderationDetail:'Includes the current revision’s content check result when available. Missing modality scores mean no input was scored for that modality.',
  reviewResource:'Content flags require approval or rejection. Approval publishes the held resource; rejection does not delete its files.',
  getMyProfile:'Private onboarding constraints: locked_school_id is omitted when the verified domain has no school mapping; approved_school_ids contains exact-school overrides for the current verified domain. Neither field is public profile data. School and campus derive from programme_id.',
  upsertMyProfile:'With a mapped verified domain, programme must belong to that school or an approved exact-school override. A NULL mapping imposes no school restriction; inactive mappings retain their lock. Mismatch returns 422 school_locked_to_email_domain. School and campus derive from programme_id.',
  createSupport:'Requires an existing profile, including for suspended students. Use category school_change with requested_school_id (active school/campus) and a nonblank reason of at most 2000 characters; omit requested_year. Other categories forbid requested_school_id. One pending school request per student; duplicate intake returns 409 conflict. Requester identity is server-bound. Request details cannot be edited.',
  listMySupport:'Lists only requests owned by the current user, including requested_school_id for school_change; captured email domain and override records remain private to the server.',
  adminSupport:'Administrator queue supports category=school_change and status=pending filters; includes requested_school_id, requester_name and requester_email.',
  reviewSupport:'School approval grants a domain-bound audited override; the student then selects a programme in that school through PUT /me/profile. Approval does not change the profile, campus, programme or admission year. Rejection grants no override. Already reviewed requests return 409 invalid_state. Changed requester domain on approval returns 409 school_change_domain_changed; reject the stale pending request before submitting another. Decision reason is required for either outcome.',
};
const hookError = z.object({error:z.object({http_code:z.number().int(),message:z.string()})});
registry.registerComponent('securitySchemes','bearerAuth',{type:'http',scheme:'bearer',bearerFormat:'JWT'});
const apiError = registry.register('ErrorResponse',errorSchema);
const publicError = registry.register('PublicError',z.union([apiError,registry.register('GatewayError',gatewayError)]));
for (const endpoint of endpoints) {
  const schema = schemas[endpoint.operationId as OperationId];
  const responseSchema = endpoint.guard === 'Hook' ? z.union([schema.responses[endpoint.status],hookError]) : schema.responses[endpoint.status];
  const body = !schema.body.safeParse(undefined).success;
  const contentType = endpoint.operationId === 'swagger' ? 'text/html' : 'application/json';
  const responses: Record<string, { description: string; headers?: z.ZodObject; content?: Record<string,{schema: z.ZodType}> }> = {
    [endpoint.status]: { description: endpoint.guard === 'Hook' ? 'Accepted or policy denial in error.http_code' : 'Success', ...(endpoint.status === 204 ? {} : { content:{[contentType]:{schema:responseSchema}} }) },
  };
  for (const status of [400,401,403,404,405,409,413,415,422,429,500,503]) responses[status] = { description: status === 429 ? 'Rate limited; Retry-After gives seconds' : 'API error envelope; Kong may instead return {message} before the handler', content:{'application/json':{schema:endpoint.guard === 'Hook' ? hookError : endpoint.operationId === 'readyz' && status === 503 ? z.object({status:z.literal('unready')}) : ['Hook','Internal'].includes(endpoint.guard) ? apiError : publicError}} };
  responses[405].headers = z.object({Allow:z.string()});
  responses[429].headers = z.object({'Retry-After':z.string()});
  const requestExamples: Record<string,{summary:string;value:Record<string,unknown>}> | undefined = endpoint.operationId === 'createSupport' ? {
    school_change:{summary:'Request a school transfer',value:{category:'school_change',requested_school_id:'eeeeeeee-1111-4111-8111-111111111111',reason:'Transferred to the requested school'}},
    batch_correction:{summary:'Request an admission-year correction',value:{category:'batch_correction',requested_year:2025,reason:'Admission year needs correction'}},
    feedback:{summary:'General feedback',value:{category:'feedback',reason:'Feedback about catalogue navigation'}},
  } : endpoint.operationId === 'reviewSupport' ? {
    approve:{summary:'Grant the requested school override',value:{approve:true,reason:'School transfer verified'}},
    reject:{summary:'Reject without granting access',value:{approve:false,reason:'Transfer could not be verified'}},
  } : undefined;
  registry.registerPath({
    method:endpoint.method.toLowerCase() as 'get' | 'post' | 'put', path:endpoint.path, operationId:endpoint.operationId,
    tags:[endpoint.path.split('/')[3]], summary:endpoint.operationId, description:`${endpoint.srs}. ${operationNotes[endpoint.operationId] ?? ''} Guard: ${endpoint.guard}. ${guardNotes[endpoint.guard] ?? ''}${['Hook','Internal'].includes(endpoint.guard) ? 'Private listener only; blocked at public Kong ingress.' : ''}`,
    security:['Public','Hook','Internal'].includes(endpoint.guard) ? [] : [{bearerAuth:[]}],
    request:{ ...(endpoint.guard === 'Hook' ? {headers:z.object({'webhook-id':z.string(),'webhook-timestamp':z.string(),'webhook-signature':z.string()})} : endpoint.operationId === 'submitResource' ? {headers:z.object({'Idempotency-Key':z.uuid().optional()})} : {}), params:schema.params, query:schema.query, ...(body ? {body:{required:true,content:{'application/json':{schema:schema.body,...(requestExamples ? {examples:requestExamples} : {})}}}} : {}) },
    responses,
  });
}
export function getOpenApiDocument() {
  const document = new OpenApiGeneratorV31(registry.definitions).generateDocument({openapi:'3.1.0',info:{title:'NustVerse API',version:'0.1.0',description:'Complete backend endpoint inventory. Release acceptance gates are documented in DATABASE_PROGRESS.md.'},servers:[{url:'/',description:'Same origin as the API; local gateway http://127.0.0.1:8000'}]});
  Object.assign(document.paths!['/api/v1/docs']!.get!, {'x-aliases':['/api/docs']});
  return document;
}
export async function getSwaggerHtml(nonce: string): Promise<string> {
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(nonce)) throw new Error('Invalid CSP nonce');
  const [js,css] = await Promise.all([readFile(join(process.cwd(),'node_modules/swagger-ui-dist/swagger-ui-bundle.js'),'utf8'),readFile(join(process.cwd(),'node_modules/swagger-ui-dist/swagger-ui.css'),'utf8')]);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NustVerse API</title><style nonce="${nonce}">${css.replace(/<\/style/gi,'<\\/style')}</style></head><body><div id="swagger-ui"></div><script nonce="${nonce}">${js.replace(/<\/script/gi,'<\\/script')}</script><script nonce="${nonce}">SwaggerUIBundle({url:'/api/v1/openapi.json',dom_id:'#swagger-ui',validatorUrl:null,persistAuthorization:false});</script></body></html>`;
}
