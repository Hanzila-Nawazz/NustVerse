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
  startAzureOAuth:'Send the configured web origin and the base64url SHA-256 digest of a client-generated verifier. Navigate to authorize_url. The redirect uses /auth/callback. An unlisted origin returns 422 oauth_redirect_not_allowed.',
  finishAzureOAuth:'Exchange the callback code with the same tab’s PKCE verifier. Returns the login session shape. Invalid or expired proofs return 401 oauth_code_invalid. Azure identity, tenant, verified email and exact active domain are checked before issuing tokens. Unfinished profiles use the existing /me/profile onboarding flow.',
  register:'Takes the email only; the password is chosen on the confirmation link, which always goes to the typed address. The response is the same when an account exists; that inbox then gets a password reset link. A student\'s school address and student.nust.edu.pk address open the same account.',
  login:'A student may use the school address or the student.nust.edu.pk address with a password chosen on either one. Both open the same account.',
  resendVerification:'Returns 202 for any valid email accepted by the API. Delivery to the typed address is attempted after the response for an eligible pending signup.',
  requestPasswordReset:'Returns 202 with accepted:true regardless of account existence or provider delivery. The link goes to the typed address. When that address has no sign-in yet but the student has an account under their other address, it gets a type=signup link instead, which also asks for a password. The recovery callback uses type=recovery and asks for the new password before submitting the hash to /auth/verify.',
  verifyEmail:'Submit the callback token_hash and type. Signup and recovery require password in the same request and return a session after setting it, so only the person who opened the inbox link knows the password. When Auth refuses the password, the response is still 200 and password_refused is password_weak, password_leaked or password_unchanged: the link is used, so keep the returned session and send another password to PATCH /auth/password. Recovery also revokes other sessions. Provider invite and magiclink links return session tokens. For email_change, email_change_pending is true after the first confirmation and false after both inboxes confirm.',
  requestEmailChange:'Sends a confirmation to the current and new inboxes. The new address must use an active allowed domain and match the existing school or an override bound to that domain. Both confirmations are required before the address changes. Nothing is sent when the address already opens this account. A session signed in with the student\'s other address gets 409 main_address_required.',
  requestReauthentication:'Sends a code to the current email for use as nonce in PATCH /auth/password. Requires an active verified session.',
  changePassword:'Accepts a new password and, when required by Auth, the numeric nonce from POST /auth/reauthenticate. Returns 403 reauthentication_required or reauthentication_invalid when Auth rejects the proof, and 422 password_weak, password_leaked or password_unchanged when Auth refuses the password. Updates the password and revokes other sessions.',
  listSettings:'Returns the full runtime registry in key order. Use value_type, default_value, and any min_value, max_value or allowed_values to build an administrator form.',
  patchSetting:'Send expected with the value you opened to be refused with 409 stale_edit when someone changed it since. Send a typed JSON value and a nonblank reason. The response is the current setting. Unknown keys return 404; invalid values return 422. Value changes are audited. Read the registry for each key’s current bounds and allowed values.',
  allowedDomains:'Lists active exact email domains eligible for registration. Private school constraints are returned by GET /me/profile after verification.',
  adminDomains:'Lists active and inactive allowed domains, with school_id when mapped.',
  createAdminAllowedDomain:'Create an exact institution domain with an optional school mapping and a required audit reason.',
  updateAdminAllowedDomain:'Update the school mapping or registration eligibility with a required audit reason. Use clear_school to remove the mapping. Deactivation blocks new signup and retains the school lock for existing verified accounts.',
  createDraft:'Send offering_id, or offering with course_id and optional term_id and instructor_id. The matching offering is found or created; leave out the term or instructor when not known. Sending both is 422. A student whose verified email domain maps to a school may only choose offerings of that school or of an approved school change (403 school_locked). Built-in administrators and moderators are not locked.',
  updateDraft:'Accepts offering_id or offering, as in createDraft. Changing the offering applies the same school lock as createDraft (403 school_locked).',
  submitResource:'Accepts asynchronous processing. File checks run before content screening, then the resource enters pending_review. Search and student downloads require publication.',
  editMetadata:'Editing published title or description returns the resource to processing for content checks and review. Tag-only edits stay published.',
  dismissReports:'Mark every open report on a published or hidden resource as resolved, with a reason of 3 to 500 characters. The resource keeps its status. Same scope as listReports; your own upload is 403 and a resource with no open reports is 409 invalid_state. A hidden or archived review decision also resolves open reports.',
  listReports:'Published or hidden resources with open (unresolved) student reports, most reports first, then the oldest first report. Excludes your own uploads. Moderators only see their programme scope. Optional programme_id narrows to courses in that programme. latest_reasons holds up to 3 newest reports, with details cut to 200 characters.',
  moderationQueue:'Oldest pending items first. Your own uploads are listed with is_own_upload true, but someone else has to approve them. Optional course_id and school_id filters can be combined. Moderators only see scoped, non-escalated items. A flagged item stays pending_review with action hold until approval or rejection.',
  escalated:'Administrator-only queue of items past escalation_at. Supports the same filters and content_check result as the moderator queue.',
  moderationDetail:'Includes the current revision’s content check result when available. Missing modality scores mean no input was scored for that modality.',
  reviewCatalogueRequest:'A moderator in scope can only send another student\'s request on with pending_admin. Approving and rejecting need an administrator, at either stage. Approval needs exactly one of resolved_id (an entry that already exists) or new_entry (add it now). new_entry takes name and code for a course, name for an instructor or type, and season and year for a term. The entry is linked to the programme, or its school for an instructor, and saved with the decision. 409 conflict means that course code, term or type already exists. Reason is required for a rejection only.',
  reviewResource:'Review a held item with published or rejected. Rejection requires a reason and retains private files. A changes_requested decision on a held item returns 409 invalid_state. An administrator who is not the uploader can restore a hidden or archived resource with published; 409 conflict means the same file was uploaded again since.',
  hiddenResources:'Hidden and archived resources, latest change first. hidden_resources in the admin stats counts the same list.',
  search:'Search is published-only. Result page size uses search.page_size and is returned in pagination.per_page. pagination.total is the full match count (absent past the last page); use pagination.has_more to continue.',
  suggestions:'Returns course and instructor suggestions using the current search.suggestion_min_chars and search.suggestion_limit settings.',
  getMyProfile:'Private onboarding constraints: locked_school_id is omitted when the verified domain has no school mapping, except that a student-pattern address on student.nust.edu.pk takes the school from its suffix; approved_school_ids contains exact-school overrides for the current verified domain. Neither field is public profile data. School and campus derive from programme_id. avatar_url is a signed inline GET valid for at most 300 seconds, or null.',
  upsertMyProfile:'With a mapped verified domain or a student-pattern address on student.nust.edu.pk, programme must belong to that school or an approved exact-school override. A NULL mapping imposes no school restriction; inactive mappings retain their lock. Mismatch returns 422 school_locked_to_email_domain. School and campus derive from programme_id.',
  createSupport:'Requires an existing profile, including for suspended students. Use category school_change with requested_school_id (active school/campus) and a nonblank reason of at most 2000 characters; omit requested_year. Other categories forbid requested_school_id. One pending school request per student; duplicate intake returns 409 conflict. Requester identity is server-bound. Request details cannot be edited.',
  createAvatarUploadURL:'Requires an existing profile. Returns a signed PUT for the exact byte_size and content_type, valid for at most 10 minutes. Send the file bytes with exactly upload.headers and no API token, then call PUT /me/avatar with upload_key. Uses the signing rate limit.',
  setAvatar:'upload_key must come from POST /me/avatar/upload-url for this account (403 forbidden otherwise). The stored object must be at most 2097152 bytes and its magic bytes must be JPEG, PNG or WebP and match the declared type; otherwise 422 invalid_upload. SVG and other formats are rejected. Replaces any previous avatar. Uses the signing rate limit.',
  removeAvatar:'Clears the avatar and deletes its private object. Idempotent; returns the profile with avatar_url null.',
  getPublicProfile:'avatar_url is a signed inline GET valid for at most 300 seconds, or null. Request the profile again for a fresh URL.',
  getMyPermissions:'Effective view, edit and remove flags per module for navigation. Built-in administrators get every flag. Plain students and built-in moderators keep full browse and upload; a student holding any custom role gets browse and upload only from the custom roles. The API enforces the same rules and returns 403 otherwise.',
  createTag:'Creates or returns a tag by name. The name is trimmed, lowercased and its spaces collapsed; an existing tag with the same name in any case is returned. A deactivated tag returns 409 tag_inactive. Each student may create 20 tags per hour (429 rate_limited with Retry-After).',
  listRoles:'System roles (is_system true, read-only) come first, then custom roles. Each role lists its stored permission rows and user_count. Permissions are enforced only for custom roles.',
  createRole:'code is derived from name as a lowercase hyphen slug of at most 40 characters; a taken code returns 409 conflict. Each module appears at most once; rows with no true flag are not stored. Only system administrators may create, change or delete roles.',
  updateRole:'Send expected with the values you opened to be refused with 409 stale_edit when someone changed them since. Changes name, description or the full permission set. The code never changes. System roles return 409 role_locked.',
  deleteRole:'Custom roles only. System roles return 409 role_locked; a role still held by any user returns 409 role_in_use.',
  roleUsers:'Users holding the role, ordered by display name. Unknown code returns 404.',
  grantRole:'role_code may be any existing role except student. An unknown code returns 422. Only system administrators may grant roles.',
  revokeRole:'role may be any role except student. Removing the last active administrator returns 409 last_active_administrator. Only system administrators may revoke roles.',
  listMySupport:'Lists only requests owned by the current user, including requested_school_id for school_change; captured email domain and override records remain private to the server.',
  flaggedAccounts:'Accounts at or over the accounts.held_upload_limit or accounts.report_limit setting within accounts.flag_days. Suspended accounts and your own are left out. Moderators see an account when at least one of its resources is in their scope, and only those resources are listed. A held upload stops counting when a reviewer publishes it, a report when a reviewer dismisses it, and both after an administrator decides on a request or lifts a suspension.',
  requestSuspension:'Ask an administrator to suspend a flagged account. Suspends nothing by itself. 404 when the account is not flagged or not in your scope, 409 conflict when a request is already waiting.',
  listSuspensionRequests:'Waiting requests first, oldest first, then decided ones, newest first.',
  reviewSuspension:'Approve to suspend the account with the given reason, or reject to leave it active. Either decision starts the count again. 403 on a request about your own account, 409 invalid_state when already decided, 409 last_active_administrator for the only administrator.',
  adminSupport:'Administrator queue supports category=school_change and status=pending filters; includes requested_school_id, requester_name and requester_email.',
  reviewSupport:'School approval grants a domain-bound audited override; the student then selects a programme in that school through PUT /me/profile. Approval does not change the profile, campus, programme or admission year. Rejection grants no override. Already reviewed requests return 409 invalid_state. Changed requester domain on approval returns 409 school_change_domain_changed; reject the stale pending request before submitting another. Decision reason is required for either outcome.',
};
const exampleId = 'eeeeeeee-1111-4111-8111-111111111111';
const exampleTime = '2026-12-06T12:00:00Z';
const settingExample = {
  id:exampleId,key:'uploads.daily_limit',value_type:'integer',value:12,default_value:15,
  min_value:1,max_value:500,description:'Daily first submissions per student',updated_by:exampleId,
  updated_at:exampleTime,
};
const heldQueueItem = {
  resource_id:exampleId,title:'Synthetic calculus notes',status:'pending_review',uploader_id:exampleId,
  uploader_name:'Synthetic Student',course_id:exampleId,course_code:'MA101',course_title:'Calculus',
  school_abbreviation:'TEST',resource_type_name:'Notes',content_kind:'files',file_count:1,duplicate_count:0,
  content_check:{provider:'local',text_score:0.92,flagged:true,text_threshold:0.85,image_threshold:0.85,
    action:'hold',checked_at:exampleTime},
  pending_since:exampleTime,escalation_at:'2026-12-09T12:00:00Z',is_escalated:false,is_own_upload:false,
};
const queuePage = {page:1,per_page:20,has_more:false};
const successExamples: Record<string, {summary:string;value:unknown}> = {
  verifyEmail:{summary:'One inbox has confirmed the email change',value:{email_change_pending:true}},
  patchSetting:{summary:'Updated daily upload quota',value:settingExample},
  moderationQueue:{summary:'Pending resource with a text content flag',value:{items:[heldQueueItem],pagination:queuePage}},
  escalated:{summary:'Escalated resource with a text content flag',
    value:{items:[{...heldQueueItem,is_escalated:true}],pagination:queuePage}},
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
  const example = successExamples[endpoint.operationId];
  const responses: Record<string, { description: string; headers?: z.ZodObject; content?: Record<string,{schema: z.ZodType; examples?: Record<string,{summary:string;value:unknown}>}> }> = {
    [endpoint.status]: { description: endpoint.guard === 'Hook' ? 'Accepted or policy denial in error.http_code' : 'Success', ...(endpoint.status === 204 ? {} : { content:{[contentType]:{schema:responseSchema,...(example ? {examples:{synthetic:example}} : {})}} }) },
  };
  for (const status of [400,401,403,404,405,409,413,415,422,429,500,503]) responses[status] = { description: status === 429 ? 'Rate limited; Retry-After gives seconds' : 'API error envelope; Kong may instead return {message} before the handler', content:{'application/json':{schema:endpoint.guard === 'Hook' ? hookError : endpoint.operationId === 'readyz' && status === 503 ? z.object({status:z.literal('unready')}) : ['Hook','Internal'].includes(endpoint.guard) ? apiError : publicError}} };
  responses[405].headers = z.object({Allow:z.string()});
  responses[429].headers = z.object({'Retry-After':z.string()});
  const requestExamples: Record<string,{summary:string;value:Record<string,unknown>}> | undefined = endpoint.operationId === 'verifyEmail' ? {
    signup:{summary:'Confirm email after signup',value:{type:'signup',token_hash:'synthetic-token-hash',password:'Synthetic123'}},
    recovery:{summary:'Complete password recovery',value:{type:'recovery',token_hash:'synthetic-token-hash',password:'Synthetic123'}},
    email_change:{summary:'Confirm from either inbox',value:{type:'email_change',token_hash:'synthetic-token-hash'}},
    invite:{summary:'Verify a Supabase-issued invitation',value:{type:'invite',token_hash:'synthetic-token-hash'}},
    magiclink:{summary:'Verify a Supabase-issued sign-in link',value:{type:'magiclink',token_hash:'synthetic-token-hash'}},
  } : endpoint.operationId === 'createSupport' ? {
    school_change:{summary:'Request a school transfer',value:{category:'school_change',requested_school_id:'eeeeeeee-1111-4111-8111-111111111111',reason:'Transferred to the requested school'}},
    batch_correction:{summary:'Request an admission-year correction',value:{category:'batch_correction',requested_year:2025,reason:'Admission year needs correction'}},
    feedback:{summary:'General feedback',value:{category:'feedback',reason:'Feedback about catalogue navigation'}},
  } : endpoint.operationId === 'reviewSupport' ? {
    approve:{summary:'Grant the requested school override',value:{approve:true,reason:'School transfer verified'}},
    reject:{summary:'Reject without granting access',value:{approve:false,reason:'Transfer could not be verified'}},
  } : endpoint.operationId === 'patchSetting' ? {
    daily_limit:{summary:'Set uploads.daily_limit',value:{value:12,reason:'Adjust the local pilot quota'}},
    text_threshold:{summary:'Set content_checks.text_threshold',value:{value:0.85,reason:'Use the baseline text threshold'}},
    hold_action:{summary:'Set content_checks.action',value:{value:['hold'],reason:'Verify the configured hold policy'}},
  } : endpoint.operationId === 'reviewResource' ? {
    publish:{summary:'Approve and publish a pending resource',value:{decision:'published'}},
    reject:{summary:'Reject a pending resource',value:{decision:'rejected',reason:'Content does not meet the contribution policy'}},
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
