import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import type * as DTO from './contracts';
import { hookPayloadSchema } from './supabase';
extendZodWithOpenApi(z);
export const uuid = z.uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const timestamp = z.iso.datetime({ offset: true });
const optText = z.string().optional();
const empty = z.strictObject({});
const noBody = z.undefined();
const year = z.number().int().min(1900).max(9999);
// System codes plus custom role slugs. Existence is checked against public.roles by the domain.
export const roleCode = z.string().max(40).regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
const role = roleCode;
const residence = z.enum(['hostellite', 'day_scholar']);
const season = z.enum(['Spring', 'Summer', 'Fall', 'Winter']);
const kind = z.enum(['course', 'instructor', 'term', 'resource_type']);
const requestStatus = z.enum(['pending_moderator', 'pending_admin', 'approved', 'rejected']);
const integerQuery = (max: number, fallback: number) => z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().min(1).max(max)).default(fallback);
const flag = z.enum(['true', 'false']).transform(v => v === 'true').optional();
const page = { page: integerQuery(500, 1), per_page: integerQuery(100, 20) };
const activePage = { ...page, include_inactive: flag };
export const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string(), request_id: z.string(), details: z.record(z.string(), z.string()).optional() }) });
const scopeSchema = z.object({ programme_id: uuid, programme_name: z.string(), admission_year: year, assigned_at: timestamp });
export const myProfileSchema = z.object({
  id: uuid, email: z.email(), email_verified: z.boolean(), locked_school_id: uuid.optional(), approved_school_ids: z.array(uuid).optional(), has_profile: z.boolean(), is_profile_complete: z.boolean(), display_name: z.string(),
  campus_id: uuid.optional(), campus_code: optText, campus_name: optText, school_id: uuid.optional(), school_abbreviation: optText, school_name: optText, programme_id: uuid.optional(), programme_name: optText, admission_year: year.optional(), year_tag: optText,
  section: optText, residence: residence.optional(), show_section: z.boolean(), show_residence: z.boolean(), batch_self_changes: z.number().int().min(0).max(1), is_suspended: z.boolean(), suspended_at: timestamp.optional(), suspension_reason: optText,
  roles: z.array(role), moderator_scopes: z.array(scopeSchema).optional(), created_at: timestamp.optional(), updated_at: timestamp.optional(),
  avatar_url: z.url().nullable(),
}) satisfies z.ZodType<DTO.MyProfile>;
export const publicProfileSchema = z.object({ id: uuid, display_name: z.string(), campus_id: uuid.optional(), campus_code: optText, school_id: uuid.optional(), school_abbreviation: optText, programme_id: uuid.optional(), programme_name: optText, admission_year: year.optional(), year_tag: optText, section: optText, residence: residence.optional(), published_resource_count: z.number().int().nonnegative(), helpful_vote_total: z.number().int().nonnegative(), avatar_url: z.url().nullable() }) satisfies z.ZodType<DTO.PublicProfile>;
const base = { id: uuid, created_at: timestamp };
export const campusSchema = z.object({ ...base, code: z.string(), name: z.string(), city: z.string(), location: optText, is_active: z.boolean() }) satisfies z.ZodType<DTO.Campus>;
export const schoolSchema = z.object({ ...base, campus_id: uuid, campus_code: optText, name: z.string(), abbreviation: z.string(), is_active: z.boolean() }) satisfies z.ZodType<DTO.School>;
export const programmeSchema = z.object({ ...base, school_id: uuid, school_abbreviation: optText, campus_id: uuid.optional(), name: z.string(), duration_years: z.number().int().positive(), is_active: z.boolean() }) satisfies z.ZodType<DTO.Programme>;
export const courseSchema = z.object({ ...base, school_id: uuid, school_abbreviation: optText, code: z.string(), normalized_code: z.string(), title: z.string(), is_active: z.boolean() }) satisfies z.ZodType<DTO.Course>;
const aliasSchema = z.object({ ...base, course_id: uuid, alias: z.string() });
export const courseDetailSchema = courseSchema.extend({ aliases: z.array(aliasSchema), programmes: z.array(programmeSchema) });
export const instructorSchema = z.object({ ...base, name: z.string(), description: optText, school_ids: z.array(uuid).optional(), is_active: z.boolean() }) satisfies z.ZodType<DTO.Instructor>;
export const termSchema = z.object({ ...base, season, year: z.number().int().min(1).max(9999) }) satisfies z.ZodType<DTO.Term>;
export const resourceTypeSchema = z.object({ ...base, name: z.string(), description: optText, is_active: z.boolean() }) satisfies z.ZodType<DTO.ResourceType>;
export const tagSchema = z.object({ ...base, name: z.string(), is_active: z.boolean() }) satisfies z.ZodType<DTO.Tag>;
export const offeringSchema = z.object({ ...base, course_id: uuid, course_code: z.string(), course_title: z.string(), term_id: uuid.optional(), term_season: season.optional(), term_year: z.number().int().optional(), instructor_id: uuid.optional(), instructor_name: optText }) satisfies z.ZodType<DTO.CourseOffering>;
export const catalogueRequestSchema = z.object({ ...base, resource_id: uuid.optional(), requester_id: uuid, requester_name: optText, programme_id: uuid, programme_name: optText, kind, proposed_name: z.string(), proposed_code: optText, details: optText, status: requestStatus, resolved_course_id: uuid.optional(), resolved_instructor_id: uuid.optional(), resolved_term_id: uuid.optional(), resolved_resource_type_id: uuid.optional(), reviewed_by: uuid.optional(), reviewer_name: optText, reviewed_at: timestamp.optional(), review_reason: optText }) satisfies z.ZodType<DTO.CatalogueRequest>;
export const supportRequestSchema = z.object({ ...base, user_id: uuid, category: z.enum(['batch_correction', 'school_change', 'account_issue', 'feedback', 'other']), requested_year: year.optional(), requested_school_id: uuid.optional(), reason: z.string(), status: z.enum(['pending', 'approved', 'rejected']), reviewed_by: uuid.optional(), review_reason: optText, reviewed_at: timestamp.optional() }) satisfies z.ZodType<DTO.SupportRequest>;
const resourceStatus = z.enum(['draft', 'processing', 'pending_review', 'published', 'changes_requested', 'rejected', 'hidden', 'archived', 'check_failed']);
export const contributionSummarySchema = z.object({ id: uuid, title: optText, status: resourceStatus, course_code: optText, course_title: optText, resource_type_name: optText, updated_at: timestamp, published_at: timestamp.optional(), content_flags: z.array(z.enum(['text','image'])).optional() }) satisfies z.ZodType<DTO.ContributionSummary>;
export const sessionTokensSchema = z.object({ access_token: z.string(), refresh_token: z.string(), expires_in: z.number().positive(), token_type: z.literal('bearer'), user: z.object({ id: uuid, email_verified: z.boolean() }) }) satisfies z.ZodType<DTO.SessionTokens>;
export const listSchema = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), pagination: z.object({ page: z.number().int(), per_page: z.number().int(), total: z.number().int().optional(), has_more: z.boolean() }) });
export interface OperationSchema { params: z.ZodType; query: z.ZodType; body: z.ZodType; responses: Record<number, z.ZodType> }
function op<T extends z.ZodType, Q extends z.ZodType = typeof empty, B extends z.ZodType = typeof noBody, P extends z.ZodType = typeof empty>(response: T, status = 200, query: Q = empty as unknown as Q, body: B = noBody as unknown as B, params: P = empty as unknown as P) {
  return { params, query, body, responses: { [status]: response } };
}
const verification = z.object({ verification_required: z.literal(true) });
const email = z.email().max(254).transform(v => v.toLowerCase());
const password = z.string().min(8).max(128).regex(/^(?=[\s\S]*[A-Za-z])(?=[\s\S]*[0-9])/);
const tokenHash = text(4096);
export const allowedDomainsSchema = op(z.object({ domains: z.array(z.string()) }));
// email is the inbox to open. It comes from the typed address only, never from whether an account exists.
const emailedVerification = verification.extend({ email: z.email() });
// No password here: it is chosen by whoever opens the confirmation link, never by whoever typed the address.
export const registerSchema = op(emailedVerification, 202, empty, z.strictObject({ email }));
export const loginSchema = op(sessionTokensSchema, 200, empty, z.strictObject({ email, password: z.string().min(1).max(128) }));
export const startAzureOAuthSchema = op(z.object({ authorize_url: z.url() }), 200, empty, z.strictObject({
  redirect_origin: z.url({ protocol: /^https?$/ }),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
}));
export const finishAzureOAuthSchema = op(sessionTokensSchema, 200, empty, z.strictObject({
  code: z.string().min(1).max(2048),
  code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
}));
export const refreshSessionSchema = op(sessionTokensSchema, 200, empty, z.strictObject({ refresh_token: text(8192) }));
export const logoutSchema = op(z.undefined(), 204);
// Auth may refuse a password this schema accepts. The link is used by then, so the session still comes back.
const passwordRefusal = z.enum(['password_weak', 'password_leaked', 'password_unchanged']);
export const verifyEmailSchema = op(z.union([sessionTokensSchema.extend({ password_refused: passwordRefusal.optional() }), z.object({ email_change_pending: z.boolean() })]), 200, empty, z.discriminatedUnion('type', [
  z.strictObject({ token_hash: tokenHash, type: z.enum(['email_change', 'invite', 'magiclink']) }),
  z.strictObject({ token_hash: tokenHash, type: z.enum(['signup', 'recovery']), password }),
]));
export const resendVerificationSchema = op(emailedVerification, 202, empty, z.strictObject({ email }));
export const requestPasswordResetSchema = op(z.object({ accepted: z.literal(true), email: z.email() }), 202, empty, z.strictObject({ email }));
export const requestEmailChangeSchema = op(verification, 202, empty, z.strictObject({ email }));
export const requestReauthenticationSchema = op(verification, 202);
export const changePasswordSchema = op(noBody, 204, empty, z.strictObject({ password, nonce: z.string().regex(/^\d{6,10}$/).optional() }));
export const beforeUserCreatedSchema = op(empty, 200, empty, hookPayloadSchema);
export const getMyProfileSchema = op(myProfileSchema);
export const upsertMyProfileSchema = op(myProfileSchema, 200, empty, z.strictObject({ display_name: text(120), programme_id: uuid.optional(), admission_year: year.optional(), section: text(30).nullable().optional(), residence: residence.nullable().optional(), show_section: z.boolean(), show_residence: z.boolean() }));
export const changeOwnBatchSchema = op(myProfileSchema, 200, empty, z.strictObject({ admission_year: year }));
export const getPublicProfileSchema = op(publicProfileSchema, 200, empty, noBody, z.strictObject({ id: uuid }));
// Avatar bytes go straight to private storage; the API only signs, verifies and records keys.
const avatarKey = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const presignedPutSchema = z.object({ url: z.url(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()), expires_at: timestamp });
export const createAvatarUploadURLSchema = op(z.object({ upload_key: avatarKey, upload: presignedPutSchema, expires_at: timestamp }) satisfies z.ZodType<DTO.AvatarUploadTarget>, 201, empty, z.strictObject({ content_type: z.enum(['image/jpeg', 'image/png', 'image/webp']), byte_size: z.number().int().min(1).max(2097152) }) satisfies z.ZodType<DTO.AvatarUploadInput>);
export const setAvatarSchema = op(myProfileSchema, 200, empty, z.strictObject({ upload_key: avatarKey }) satisfies z.ZodType<DTO.SetAvatarInput>);
export const removeAvatarSchema = op(myProfileSchema);
export const listUserResourcesSchema = op(listSchema(contributionSummarySchema), 200, z.strictObject(page), noBody, z.strictObject({ id: uuid }));
export const createSupportSchema = op(supportRequestSchema, 201, empty, z.strictObject({ category: supportRequestSchema.shape.category, requested_year: year.optional(), requested_school_id: uuid.optional(), reason: text(2000) }).refine(v => (v.category === 'batch_correction') === (v.requested_year !== undefined), { path: ['requested_year'], message: 'Category and year must agree' }).refine(v => (v.category === 'school_change') === (v.requested_school_id !== undefined), { path: ['requested_school_id'], message: 'School change requires requested_school_id; other categories forbid it' }));
export const listMySupportSchema = op(listSchema(supportRequestSchema), 200, z.strictObject(page));
export const listCampusesSchema = op(listSchema(campusSchema), 200, z.strictObject(activePage));
export const listSchoolsSchema = op(listSchema(schoolSchema), 200, z.strictObject({ ...activePage, campus_id: uuid.optional() }));
export const listProgrammesSchema = op(listSchema(programmeSchema), 200, z.strictObject({ ...activePage, school_id: uuid.optional() }));
export const listCoursesSchema = op(listSchema(courseSchema), 200, z.strictObject({ ...activePage, school_id: uuid.optional(), programme_id: uuid.optional(), q: text(200).optional() }));
export const listInstructorsSchema = op(listSchema(instructorSchema), 200, z.strictObject({ ...activePage, school_id: uuid.optional(), q: text(200).optional() }));
export const listTermsSchema = op(listSchema(termSchema), 200, z.strictObject(page));
export const listResourceTypesSchema = op(listSchema(resourceTypeSchema), 200, z.strictObject(activePage));
export const listOfferingsSchema = op(listSchema(offeringSchema), 200, z.strictObject({ ...activePage, course_id: uuid.optional(), term_id: uuid.optional(), instructor_id: uuid.optional() }));
export const listTagsSchema = op(listSchema(tagSchema), 200, z.strictObject({ ...activePage, q: text(200).optional() }));
// Student tags: letters, digits, hyphen and single spaces; the domain lowercases before create-or-return.
export const tagName = z.string().trim().min(2).max(24).regex(/^[A-Za-z0-9-]+( [A-Za-z0-9-]+)*$/);
export const createTagSchema = op(tagSchema, 201, empty, z.strictObject({ name: tagName }) satisfies z.ZodType<DTO.CreateStudentTagInput>);
export const getCourseSchema = op(courseDetailSchema, 200, empty, noBody, z.strictObject({ id: uuid }));
export const createCatalogueRequestSchema = op(catalogueRequestSchema, 201, empty, z.strictObject({ resource_id: uuid.optional(), kind, proposed_name: text(200), proposed_code: text(80).regex(/^[A-Za-z0-9][A-Za-z0-9\s-]*$/).optional(), details: text(10000).optional() }));
export const listMyCatalogueRequestsSchema = op(listSchema(catalogueRequestSchema), 200, z.strictObject({ ...page, resource_id: uuid.optional() }));
export const catalogueQueueSchema = op(listSchema(catalogueRequestSchema), 200, z.strictObject({ ...page, status: requestStatus.optional(), programme_id: uuid.optional(), kind: kind.optional() }));
/** Values for a new catalogue entry: course needs name and code, term needs season and year, the others need name. */
const newCatalogueEntry = z.strictObject({ name: text(200).optional(), code: text(80).regex(/^[A-Za-z0-9][A-Za-z0-9\s-]*$/).optional(), season: season.optional(), year: z.number().int().min(1).max(9999).optional() });
export const reviewCatalogueRequestSchema = op(catalogueRequestSchema, 200, empty, z.strictObject({ decision: z.enum(['pending_admin', 'approved', 'rejected']), reason: text(2000).optional(), resolved_id: uuid.optional(), new_entry: newCatalogueEntry.optional() })
  .refine(v => v.decision === 'approved' ? (v.resolved_id === undefined) !== (v.new_entry === undefined) : v.resolved_id === undefined && v.new_entry === undefined, { path: ['resolved_id'], message: 'Approval requires either resolved_id or new_entry' })
  .refine(v => v.decision !== 'rejected' || v.reason !== undefined, { path: ['reason'], message: 'Rejection requires a reason' }), z.strictObject({ id: uuid }));
export const healthzSchema = op(z.object({ status: z.literal('ok') }));
export const readyzSchema = op(z.object({ status: z.literal('ready') }));
export const openapiSchema = op(z.record(z.string(), z.unknown()));
export const swaggerSchema = op(z.string());
const idParams = z.strictObject({ id: uuid });
const revisionParams = idParams.extend({ revisionId: uuid });
const fileParams = revisionParams.extend({ fileId: uuid });
const downloadParams = idParams.extend({ fileId: uuid });
const pageQuery = z.strictObject(page);
const tags = z.array(uuid).max(5).refine(v => new Set(v).size === v.length, 'Tags must be distinct');
const format = z.enum(['pdf','docx','pptx','xlsx','jpg','png','zip']);
const contentKind = z.enum(['files','link']);
const checkStatus = z.enum(['pending','running','passed','failed']);
const tagRef = z.object({id:uuid,name:z.string()});
export const fileViewSchema = z.object({ ...base, revision_id:uuid, slot:z.number().int().min(1).max(5), original_name:z.string(), byte_size:z.number().int().positive(), storage_state:z.enum(['quarantine','clean','deleted']), upload_completed_at:timestamp.optional(), detected_format:format.optional(), sha256:optText, antivirus_result:z.enum(['pending','clean','infected','error']), check_status:checkStatus, extracted_pages:z.number().int().nonnegative(), duplicate_of_file_id:uuid.optional() }) satisfies z.ZodType<DTO.ResourceFileView>;
export const revisionViewSchema = z.object({ ...base, resource_id:uuid, revision_number:z.number().int().positive(), content_kind:contentKind, link_url:optText, sharing_rights_confirmed_at:timestamp.optional(), check_status:checkStatus, check_job_state:z.enum(['queued','running','succeeded','failed']).optional(), check_last_error:optText, files:z.array(fileViewSchema) }) satisfies z.ZodType<DTO.ResourceRevisionView>;
const linkedRequest = z.object({ ...base, kind, proposed_name:z.string(), proposed_code:optText, status:requestStatus, review_reason:optText, resolved_id:uuid.optional(), reviewed_at:timestamp.optional() });
export const contributionDetailSchema = z.object({ ...base, uploader_id:uuid, offering_id:uuid.optional(), resource_type_id:uuid.optional(), title:optText, description:optText, status:resourceStatus, current_revision_id:uuid.optional(), first_submitted_at:timestamp.optional(), pending_since:timestamp.optional(), published_at:timestamp.optional(), updated_at:timestamp, tags:z.array(tagRef), current_revision:revisionViewSchema.optional(), content_flags:z.array(z.enum(['text','image'])).optional(), revisions:z.array(revisionViewSchema), catalogue_requests:z.array(linkedRequest), duplicate_flags:z.array(z.object({candidate_resource_id:uuid,candidate_title:z.string(),similarity:z.number()})).optional(), last_review_action:optText, last_review_reason:optText }) satisfies z.ZodType<DTO.ContributionDetail>;
const resourceFields = { id:uuid,title:z.string(),description:optText,status:resourceStatus,uploader_id:uuid,uploader_name:z.string(),uploader_year_tag:optText,offering_id:uuid,course_id:uuid,course_code:z.string(),course_title:z.string(),school_id:uuid,school_abbreviation:z.string(),term_id:uuid.optional(),term_season:season.optional(),term_year:z.number().int().optional(),instructor_id:uuid.optional(),instructor_name:optText,resource_type_id:uuid,resource_type_name:z.string(),content_kind:contentKind,link_url:optText,helpful_count:z.number().int().nonnegative(),bookmark_count:z.number().int().nonnegative(),download_count:z.number().int().nonnegative(),is_bookmarked:z.boolean(),has_voted_helpful:z.boolean(),published_at:timestamp.optional() };
export const resourceDetailSchema = z.object({...resourceFields,files:z.array(fileViewSchema),tags:z.array(tagRef),has_reported:z.boolean(),is_owner:z.boolean(),updated_at:timestamp}) satisfies z.ZodType<DTO.ResourceDetail>;
const draftFields = { offering_id:uuid.optional(),offering:z.strictObject({course_id:uuid,term_id:uuid.optional(),instructor_id:uuid.optional()}).optional(),resource_type_id:uuid.optional(),title:z.string().trim().max(120).optional(),description:z.string().trim().max(10000).optional(),tag_ids:tags.optional() };
const oneOffering = (value: { offering_id?: string; offering?: unknown }) => !(value.offering_id && value.offering);
export const getQuotaSchema = op(z.object({used_today:z.number().int(),daily_limit:z.number().int(),remaining_today:z.number().int(),timezone:z.string(),upload_date:z.iso.date()}));
const count = z.number().int().nonnegative();
// How many weeks back the dashboard week starts: 0 is the current week, 8 is the oldest allowed.
const weeksAgo = z.number().int().min(0).max(8);
const weeksAgoQuery = z.string().regex(/^(0|[1-9]\d*)$/).transform(Number).pipe(weeksAgo).default(0);
const dashboardTotals = { new_files: count, downloads: count, bookmarks: count, actions: count };
export const getDashboardStatsSchema = op(z.object({timezone:z.string(),week_start:z.iso.date(),today:z.iso.date(),days:z.array(z.object({date:z.iso.date(),...dashboardTotals})).length(7),previous_week:z.object(dashboardTotals),new_files_by_hour:z.array(z.array(count).length(24)).length(7),new_files:z.array(z.object({resource_id:uuid,title:z.string(),course_code:z.string(),resource_type_name:optText,published_at:timestamp})).max(8),uploads:z.object({published:count,in_review:count,changes_requested:count,total:count}),followed_courses:count,streak_days:count,weeks_ago:weeksAgo}) satisfies z.ZodType<DTO.DashboardStats>,200,z.strictObject({weeks_ago:weeksAgoQuery}));
export const listMyResourcesSchema = op(listSchema(contributionSummarySchema),200,z.strictObject({...page,status:resourceStatus.optional()}));
export const createDraftSchema = op(contributionDetailSchema,201,empty,z.strictObject(draftFields).refine(oneOffering));
export const manageContributionSchema = op(contributionDetailSchema,200,empty,noBody,idParams);
export const updateDraftSchema = op(contributionDetailSchema,200,empty,z.strictObject(draftFields).refine(v=>Object.keys(v).length>0).refine(oneOffering),idParams);
export const deleteDraftSchema = op(noBody,204,empty,noBody,idParams);
export const editMetadataSchema = op(contributionDetailSchema,200,empty,z.strictObject({title:text(120).min(5),description:z.string().trim().max(10000).nullable().optional(),tag_ids:tags}),idParams);
const link = z.url().max(4096).refine(v=>{const u=new URL(v);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password;});
export const createRevisionSchema = op(revisionViewSchema,201,empty,z.strictObject({content_kind:contentKind,link_url:link.optional(),confirm_sharing_rights:z.boolean()}).refine(v=>(v.content_kind==='link')===(v.link_url!==undefined)),idParams);
export const uploadURLSchema = op(z.object({session_id:uuid,file_id:uuid,revision_id:uuid,slot:z.number().int(),upload:z.object({url:z.url(),method:z.literal('PUT'),headers:z.record(z.string(),z.string()),expires_at:timestamp}),expires_at:timestamp}),201,empty,z.strictObject({slot:z.number().int().min(1).max(5),original_name:text(180).regex(/\.(pdf|docx|pptx|xlsx|jpe?g|png|zip)$/i).refine(v=>!/[\x00-\x1f\x7f/\\]/.test(v)),byte_size:z.number().int().min(1).max(26214400),content_type:text(150).regex(/^[\w.+-]+\/[\w.+-]+$/).optional()}),revisionParams);
export const completeUploadSchema = op(fileViewSchema,200,empty,z.strictObject({session_id:uuid}),fileParams);
export const removeDraftFileSchema = op(noBody,204,empty,noBody,fileParams);
export const submitResourceSchema = op(z.object({submission_id:uuid,resource:contributionDetailSchema}),202,empty,z.strictObject({idempotency_key:uuid,revision_id:uuid.optional()}),idParams);
export const getResourceSchema = op(resourceDetailSchema,200,empty,noBody,idParams);
export const relatedResourcesSchema = op(listSchema(z.object({id:uuid,title:z.string(),resource_type_name:z.string(),term_season:season.optional(),term_year:z.number().int().optional(),instructor_name:optText,helpful_count:z.number().int(),published_at:timestamp})),200,pageQuery,noBody,idParams);
export const downloadURLSchema = op(z.object({download_id:uuid,file_id:uuid,url:z.url(),expires_at:timestamp,disposition:z.enum(['attachment','inline'])}),201,empty,z.strictObject({disposition:z.enum(['attachment','inline']).optional()}),downloadParams);
export const listBookmarksSchema = op(listSchema(z.object({resource_id:uuid,title:z.string(),course_code:z.string(),course_title:z.string(),resource_type_name:z.string(),content_kind:contentKind,helpful_count:z.number().int(),published_at:timestamp,bookmarked_at:timestamp})),200,pageQuery);
export const addBookmarkSchema = op(z.object({resource_id:uuid,bookmarked:z.boolean()}),200,empty,noBody,idParams);
export const removeBookmarkSchema = addBookmarkSchema;
export const addHelpfulSchema = op(z.object({resource_id:uuid,helpful_count:z.number().int(),has_voted_helpful:z.boolean()}),200,empty,noBody,idParams);
export const removeHelpfulSchema = addHelpfulSchema;
const reportCategory = z.enum(['wrong_course','duplicate','broken_file_or_link','copyright','inappropriate','other']);
export const reportResourceSchema = op(z.object({resource_id:uuid,reported:z.boolean(),auto_hidden:z.boolean()}),201,empty,z.strictObject({category:reportCategory,details:text(10000).optional()}).refine(v=>v.category!=='other'||!!v.details),idParams);
const searchCard = z.object({...resourceFields,file_formats:z.array(format),file_count:z.number().int(),total_bytes:z.number().int(),tags:z.array(z.string()),score:z.number(),published_at:timestamp}).omit({status:true,offering_id:true,link_url:true}) satisfies z.ZodType<DTO.SearchResultItem>;
export const searchSchema = op(listSchema(searchCard),200,z.strictObject({q:z.string().trim().max(200).optional(),school_id:uuid.optional(),programme_id:uuid.optional(),course_id:uuid.optional(),instructor_id:uuid.optional(),type_id:uuid.optional(),term_id:uuid.optional(),format:format.optional(),sort:z.enum(['relevance','newest','helpful']).default('relevance'),page:page.page}));
export const suggestionsSchema = op(z.object({items:z.array(z.object({kind:z.enum(['course','instructor']),id:uuid,label:z.string()})).max(50)}),200,z.strictObject({q:z.string().trim().max(200)}));
// A role has no uuid, so its audit id is a hash of the code (roleAuditId). It has the shape of a uuid but not the version digits.
const auditId = z.guid();
const auditSchema = z.object({...base,actor_id:uuid.optional(),actor_name:optText,entity_type:z.string(),entity_id:auditId,entity_name:optText,action:z.string(),reason:optText,details:z.record(z.string(),z.unknown())}) satisfies z.ZodType<DTO.AuditLogEntry>;
const contentScore = z.number().min(0).max(1);
const contentCheck = z.object({
  provider: z.enum(['local','azure']),
  text_score: contentScore.optional(),
  image_score: contentScore.optional(),
  flagged: z.boolean(),
  text_threshold: contentScore,
  image_threshold: contentScore,
  action: z.literal('hold').optional(),
  checked_at: timestamp,
}) satisfies z.ZodType<DTO.ContentCheckResult>;
const queueItem = z.object({resource_id:uuid,title:z.string(),status:resourceStatus,uploader_id:uuid,uploader_name:z.string(),uploader_year_tag:optText,course_id:uuid,course_code:z.string(),course_title:z.string(),school_abbreviation:z.string(),term_season:season.optional(),term_year:z.number().int().optional(),instructor_name:optText,resource_type_name:z.string(),content_kind:contentKind,file_count:z.number().int(),duplicate_count:z.number().int(),content_check:contentCheck.optional(),pending_since:timestamp,escalation_at:timestamp,is_escalated:z.boolean(),is_own_upload:z.boolean()}) satisfies z.ZodType<DTO.ModerationQueueItem>;
const moderationQuery = z.strictObject({...page,course_id:uuid.optional(),school_id:uuid.optional()});
export const moderationQueueSchema = op(listSchema(queueItem),200,moderationQuery);
export const escalatedSchema = op(listSchema(queueItem),200,moderationQuery);
const reportedReason = z.object({category:reportCategory.optional(),details:z.string().max(200).optional(),created_at:timestamp}) satisfies z.ZodType<DTO.ReportedReason>;
const reportedResource = z.object({resource_id:uuid,title:z.string(),status:z.enum(['published','hidden']),uploader_id:uuid,uploader_name:z.string(),course_id:uuid,course_code:z.string(),course_title:z.string(),programme_names:z.array(z.string()),report_count:z.number().int().min(1),first_reported_at:timestamp,last_reported_at:timestamp,latest_reasons:z.array(reportedReason).max(3)}) satisfies z.ZodType<DTO.ReportedResourceItem>;
export const dismissReportsSchema = op(z.object({resource_id:uuid,dismissed_count:z.number().int().min(1)}) satisfies z.ZodType<DTO.DismissReportsResult>,200,empty,z.strictObject({reason:z.string().trim().min(3).max(500)}) satisfies z.ZodType<DTO.DismissReportsInput>,z.strictObject({resourceId:uuid}));
export const listReportsSchema = op(listSchema(reportedResource),200,z.strictObject({...page,programme_id:uuid.optional()}));
const moderationFile = fileViewSchema.omit({revision_id:true,created_at:true,upload_completed_at:true}).extend({extracted_preview:optText});
const moderationDetail = z.object({...resourceFields,resource_id:uuid,revision_id:uuid,revision_number:z.number().int(),tags:z.array(z.string()),files:z.array(moderationFile),content_check:contentCheck.optional(),duplicate_flags:z.array(z.object({candidate_resource_id:uuid,candidate_title:z.string(),candidate_status:resourceStatus,similarity:z.number(),created_at:timestamp})),reports:z.array(z.object({reporter_id:uuid,reporter_name:z.string(),reason:z.string(),created_at:timestamp,resolved_at:timestamp.optional(),resolution_reason:optText})),audit_history:z.array(auditSchema.omit({entity_type:true,entity_id:true})),pending_since:timestamp.optional(),escalation_at:timestamp.optional(),is_escalated:z.boolean(),is_own_upload:z.boolean(),updated_at:timestamp}).omit({id:true,term_id:true,instructor_id:true,helpful_count:true,bookmark_count:true,download_count:true,is_bookmarked:true,has_voted_helpful:true}) satisfies z.ZodType<DTO.ModerationResourceDetail>;
export const moderationDetailSchema = op(moderationDetail,200,empty,noBody,idParams);
export const moderationPreviewSchema = op(z.object({file_id:uuid,url:z.url(),expires_at:timestamp}),201,empty,noBody,downloadParams);
export const reviewResourceSchema = op(z.object({resource_id:uuid,status:resourceStatus}),200,empty,z.strictObject({decision:z.enum(['published','changes_requested','rejected','hidden','archived']),reason:text(2000).optional()}).refine(v=>!['changes_requested','rejected'].includes(v.decision)||!!v.reason),idParams);
export const resourceHistorySchema = op(listSchema(auditSchema),200,pageQuery,noBody,idParams);
const notificationSchema = z.object({...base,event_id:uuid,kind:z.string(),topic:z.string(),entity_id:uuid,resource_id:uuid.optional(),resource_title:optText,course_id:uuid.optional(),course_code:optText,course_title:optText,payload:z.record(z.string(),z.unknown()),is_read:z.boolean(),read_at:timestamp.optional()}) satisfies z.ZodType<DTO.NotificationItem>;
export const notificationsSchema = op(listSchema(notificationSchema),200,z.strictObject({...page,unread_only:flag}));
export const unreadCountSchema = op(z.object({unread_count:z.number().int()}));
export const readNotificationSchema = op(z.object({id:uuid,read_at:timestamp}),200,empty,noBody,idParams);
export const readAllNotificationsSchema = op(z.object({marked_count:z.number().int()}));
const preferencesSchema = z.object({user_id:uuid,email_enabled:z.boolean(),email_to:z.email(),addresses:z.array(z.object({email:z.email(),verified:z.boolean()}))}) satisfies z.ZodType<DTO.NotificationPreferences>;
export const getPreferencesSchema = op(preferencesSchema);
export const putPreferencesSchema = op(preferencesSchema,200,empty,z.strictObject({email_enabled:z.boolean(),email_to:z.email().max(320).optional()}));
export const listFollowsSchema = op(listSchema(z.object({course_id:uuid,course_code:z.string(),course_title:z.string(),school_id:uuid,school_abbreviation:z.string(),followed_at:timestamp})),200,pageQuery);
export const followSchema = op(z.object({course_id:uuid,following:z.boolean()}),200,empty,noBody,idParams);
export const unfollowSchema = followSchema;
const reason = {reason:text(2000)};
const reasonBody = z.strictObject(reason);
const upperCode = text(60).regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/);
const durationYears = z.number().int().min(1).max(32767);
const named = {name:text(200)};
const description = text(10000);
// The values the administrator saw when they opened the entry. A save is refused when any of them has changed since.
const seen = z.record(z.string().max(60), z.union([z.string(),z.number(),z.boolean(),z.null()])).optional();
const patch = <T extends z.ZodRawShape>(shape:T) => z.strictObject({...shape,expected:seen,...reason}).refine(v=>Object.keys(v).some(k=>k!=='reason'&&k!=='expected'), 'At least one change required');
export const createAdminCampusSchema = op(campusSchema,201,empty,z.strictObject({code:upperCode,...named,city:text(200),location:text(500).optional(),...reason}));
export const updateAdminCampusSchema = op(campusSchema,200,empty,patch({name:named.name.optional(),city:text(200).optional(),location:text(500).nullable().optional(),is_active:z.boolean().optional()}),idParams);
export const createAdminSchoolSchema = op(schoolSchema,201,empty,z.strictObject({campus_id:uuid,...named,abbreviation:upperCode,...reason}));
export const updateAdminSchoolSchema = op(schoolSchema,200,empty,patch({name:named.name.optional(),abbreviation:upperCode.optional(),is_active:z.boolean().optional()}),idParams);
export const createAdminProgrammeSchema = op(programmeSchema,201,empty,z.strictObject({school_id:uuid,...named,duration_years:durationYears,...reason}));
export const updateAdminProgrammeSchema = op(programmeSchema,200,empty,patch({name:named.name.optional(),duration_years:durationYears.optional(),is_active:z.boolean().optional()}),idParams);
const courseCode = text(80).regex(/^[A-Za-z0-9][A-Za-z0-9\s-]*$/);
export const createAdminCourseSchema = op(courseSchema,201,empty,z.strictObject({school_id:uuid,code:courseCode,title:text(200),...reason}));
export const updateAdminCourseSchema = op(courseSchema,200,empty,patch({code:courseCode.optional(),title:text(200).optional(),is_active:z.boolean().optional()}),idParams);
export const createAdminInstructorSchema = op(instructorSchema,201,empty,z.strictObject({...named,description:description.optional(),school_ids:z.array(uuid).max(100).refine(v=>new Set(v).size===v.length),...reason}));
export const updateAdminInstructorSchema = op(instructorSchema,200,empty,patch({name:named.name.optional(),description:description.nullable().optional(),is_active:z.boolean().optional()}),idParams);
export const createAdminResourceTypeSchema = op(resourceTypeSchema,201,empty,z.strictObject({...named,description:description.optional(),...reason}));
export const updateAdminResourceTypeSchema = op(resourceTypeSchema,200,empty,patch({name:named.name.optional(),description:description.nullable().optional(),is_active:z.boolean().optional()}),idParams);
const domainSchema = z.object({...base,domain:z.string(),school_id:uuid.optional(),is_active:z.boolean()});
export const createAdminAllowedDomainSchema = op(domainSchema,201,empty,z.strictObject({domain:text(253).toLowerCase().regex(/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/),school_id:uuid.optional(),...reason}));
export const updateAdminAllowedDomainSchema = op(domainSchema,200,empty,patch({school_id:uuid.optional(),clear_school:z.boolean().optional(),is_active:z.boolean().optional()}).refine(v=>!(v.school_id&&v.clear_school)),idParams);
export const createAdminTagSchema = op(tagSchema,201,empty,z.strictObject({name:text(60),...reason}));
export const updateAdminTagSchema = op(tagSchema,200,empty,patch({name:text(60).optional(),is_active:z.boolean().optional()}),idParams);
export const adminDomainsSchema = op(listSchema(domainSchema),200,pageQuery);
const settingKey = z.string().max(100).regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/).openapi({ example: 'uploads.daily_limit' });
const settingValue = z.union([z.number(), z.boolean(), z.string().max(4000), z.array(z.string().max(100)).max(20)]);
const settingSchema = z.object({
  id: uuid, key: settingKey, value_type: z.enum(['integer','number','boolean','enum_list','timezone','subject','template']),
  value: settingValue, default_value: settingValue, min_value: z.number().optional(), max_value: z.number().optional(),
  allowed_values: z.array(z.string()).optional(), description: z.string(), updated_by: uuid.optional(), updated_at: timestamp,
});
export const listSettingsSchema = op(z.object({items: z.array(settingSchema)}));
export const patchSettingSchema = op(settingSchema,200,empty,z.strictObject({value:settingValue,expected:z.strictObject({value:settingValue}).optional(),...reason}),z.strictObject({key:settingKey}));
export const updateTermSchema = op(termSchema,200,empty,z.strictObject({
  season:season.optional(),year:z.number().int().min(1).max(9999).optional(),expected:seen,...reason,
}).refine(b => b.season !== undefined || b.year !== undefined),idParams);
export const updateOfferingSchema = op(offeringSchema,200,empty,z.strictObject({
  term_id:uuid.nullable().optional(),instructor_id:uuid.nullable().optional(),expected:seen,...reason,
}).refine(b => b.term_id !== undefined || b.instructor_id !== undefined),idParams);
export const createTermSchema = op(termSchema,201,empty,z.strictObject({season,year:z.number().int().min(1).max(9999),...reason}));
export const createOfferingSchema = op(offeringSchema,201,empty,z.strictObject({course_id:uuid,term_id:uuid.nullable().optional(),instructor_id:uuid.nullable().optional(),...reason}));
export const mergeOfferingsSchema = op(z.object({reassigned_resources:z.number().int()}),200,empty,z.strictObject({source_offering_id:uuid,target_offering_id:uuid,...reason}).refine(v=>v.source_offering_id!==v.target_offering_id));
export const linkCoursesProgrammesSchema = op(noBody,204,empty,z.strictObject({programme_id:uuid,...reason}),idParams);
export const unlinkCoursesProgrammesSchema = op(noBody,204,empty,reasonBody,idParams.extend({programmeId:uuid}));
export const linkCoursesAliasesSchema = op(aliasSchema,201,empty,z.strictObject({alias:text(200),...reason}),idParams);
export const unlinkCoursesAliasesSchema = op(noBody,204,empty,reasonBody,idParams.extend({aliasId:uuid}));
export const linkInstructorsSchoolsSchema = op(noBody,204,empty,z.strictObject({school_id:uuid,...reason}),idParams);
export const unlinkInstructorsSchoolsSchema = op(noBody,204,empty,reasonBody,idParams.extend({schoolId:uuid}));
const adminUserSchema = z.object({...base,email:z.email(),email_verified:z.boolean(),display_name:z.string(),programme_id:uuid.optional(),programme_name:optText,admission_year:year.optional(),is_suspended:z.boolean(),suspended_at:timestamp.optional(),suspension_reason:optText,roles:z.array(role),moderator_scopes:z.array(scopeSchema).optional()}) satisfies z.ZodType<DTO.AdminUserSummary>;
export const adminUsersSchema = op(listSchema(adminUserSchema),200,z.strictObject({...page,q:text(200).optional(),role:role.optional(),is_suspended:flag,programme_id:uuid.optional()}));
// Any existing role except the default student role, which is never granted or revoked by hand.
const privilegedRole = roleCode.refine(v => v !== 'student', { message: 'The student role cannot be granted or revoked' });
export const grantRoleSchema = op(adminUserSchema,200,empty,z.strictObject({role_code:privilegedRole,...reason}),idParams);
export const revokeRoleSchema = op(noBody,204,empty,reasonBody,idParams.extend({role:privilegedRole}));
export const roleModule = z.enum(['browse','upload','review','catalogue','users','settings']);
const rolePermissionSchema = z.strictObject({module:roleModule,can_view:z.boolean(),can_edit:z.boolean(),can_remove:z.boolean()}) satisfies z.ZodType<DTO.RolePermission>;
const rolePermissions = z.array(rolePermissionSchema).max(6).refine(v=>new Set(v.map(p=>p.module)).size===v.length,{message:'Each module may appear once'});
const roleSummarySchema = z.object({code:roleCode,name:z.string(),description:optText,is_system:z.boolean(),permissions:z.array(rolePermissionSchema),user_count:z.number().int().nonnegative(),created_at:timestamp.optional(),updated_at:timestamp.optional()}) satisfies z.ZodType<DTO.RoleSummary>;
const roleParams = z.strictObject({code:roleCode});
const roleName = text(60).refine(v=>/[a-z0-9]/i.test(v),{message:'Name needs a letter or digit'});
const moduleFlags = z.object({view:z.boolean(),edit:z.boolean(),remove:z.boolean()});
export const getMyPermissionsSchema = op(z.object({is_admin:z.boolean(),is_moderator:z.boolean(),has_custom_role:z.boolean(),modules:z.object({browse:moduleFlags,upload:moduleFlags,review:moduleFlags,catalogue:moduleFlags,users:moduleFlags,settings:moduleFlags})}) satisfies z.ZodType<DTO.MyPermissions>);
export const listRolesSchema = op(z.object({items:z.array(roleSummarySchema)}));
export const createRoleSchema = op(roleSummarySchema,201,empty,z.strictObject({name:roleName,description:z.string().trim().max(300).optional(),permissions:rolePermissions,...reason}) satisfies z.ZodType<DTO.CreateRoleInput>);
export const updateRoleSchema = op(roleSummarySchema,200,empty,z.strictObject({name:roleName.optional(),description:z.string().trim().max(300).nullable().optional(),permissions:rolePermissions.optional(),expected:z.strictObject({name:z.string(),description:z.string().nullable(),permissions:rolePermissions}).partial().optional(),...reason}).refine(v=>v.name!==undefined||v.description!==undefined||v.permissions!==undefined,{message:'Nothing to update'}) satisfies z.ZodType<DTO.UpdateRoleInput>,roleParams);
export const deleteRoleSchema = op(noBody,204,empty,reasonBody,roleParams);
export const roleUsersSchema = op(listSchema(adminUserSchema),200,pageQuery,noBody,roleParams);
export const replaceScopesSchema = op(adminUserSchema,200,empty,z.strictObject({expected:z.strictObject({scopes:z.array(z.strictObject({programme_id:uuid,admission_year:year})).max(100)}).optional(),scopes:z.array(z.strictObject({programme_id:uuid,admission_year:year})).max(100).refine(v=>new Set(v.map(s=>s.programme_id+':'+s.admission_year)).size===v.length),...reason}),idParams);
export const suspendUserSchema = op(adminUserSchema,200,empty,reasonBody,idParams);
export const unsuspendUserSchema = suspendUserSchema;
export const adminSupportSchema = op(listSchema(supportRequestSchema.extend({requester_name:z.string(),requester_email:z.email(),reviewer_name:optText})),200,z.strictObject({...page,status:supportRequestSchema.shape.status.optional(),category:supportRequestSchema.shape.category.optional()}));
export const reviewSupportSchema = op(supportRequestSchema,200,empty,z.strictObject({approve:z.boolean(),...reason}),idParams);
const suspensionRequest = z.object({ ...base,user_id:uuid,user_name:z.string(),requested_by:uuid,requester_name:z.string(),reason:z.string(),held_uploads:z.number().int().nonnegative(),report_count:z.number().int().nonnegative(),status:supportRequestSchema.shape.status,reviewed_by:uuid.optional(),reviewer_name:optText,review_reason:optText,reviewed_at:timestamp.optional() }) satisfies z.ZodType<DTO.SuspensionRequest>;
const flaggedAccount = z.object({ id:uuid,display_name:z.string(),programme_name:optText,admission_year:year.optional(),held_uploads:z.number().int().nonnegative(),held_upload_limit:z.number().int().positive(),report_count:z.number().int().nonnegative(),report_limit:z.number().int().positive(),flag_days:z.number().int().positive(),last_flagged_at:timestamp,has_pending_request:z.boolean(),resources:z.array(z.object({id:uuid,title:z.string(),status:resourceStatus,held:z.boolean(),report_count:z.number().int().nonnegative()})) }) satisfies z.ZodType<DTO.FlaggedAccount>;
export const flaggedAccountsSchema = op(listSchema(flaggedAccount),200,pageQuery);
export const requestSuspensionSchema = op(suspensionRequest,201,empty,z.strictObject(reason),idParams);
export const listSuspensionRequestsSchema = op(listSchema(suspensionRequest),200,z.strictObject({...page,status:supportRequestSchema.shape.status.optional()}));
export const reviewSuspensionSchema = op(suspensionRequest,200,empty,z.strictObject({approve:z.boolean(),...reason}),idParams);
export const hiddenResourcesSchema = op(listSchema(contributionSummarySchema),200,pageQuery);
export const removeResourceSchema = op(noBody,204,empty,reasonBody,idParams);
export const noResultQueriesSchema = op(listSchema(z.object({query:z.string(),hit_count:z.number().int(),last_seen:timestamp})),200,pageQuery);
export const auditLogsSchema = op(listSchema(auditSchema),200,z.strictObject({...page,actor_id:uuid.optional(),entity_type:text(100).optional(),entity_id:auditId.optional(),action:text(100).optional()}));
export const statsSchema = op(z.object({total_users:z.number().int(),verified_active_users:z.number().int(),suspended_users:z.number().int(),published_resources:z.number().int(),pending_review_resources:z.number().int(),hidden_resources:z.number().int(),check_failed_resources:z.number().int(),pending_support_requests:z.number().int(),pending_suspension_requests:z.number().int(),pending_catalogue_moderator:z.number().int(),pending_catalogue_admin:z.number().int(),top_no_result_searches:z.array(z.object({query:z.string(),hit_count:z.number().int(),last_seen:timestamp}))}));

export const schemas = {
  listSettings: listSettingsSchema,
  patchSetting: patchSettingSchema,
  updateTerm: updateTermSchema,
  updateOffering: updateOfferingSchema,
  getQuota: getQuotaSchema,
  getDashboardStats: getDashboardStatsSchema,
  listMyResources: listMyResourcesSchema,
  createDraft: createDraftSchema,
  manageContribution: manageContributionSchema,
  updateDraft: updateDraftSchema,
  deleteDraft: deleteDraftSchema,
  editMetadata: editMetadataSchema,
  createRevision: createRevisionSchema,
  uploadURL: uploadURLSchema,
  completeUpload: completeUploadSchema,
  removeDraftFile: removeDraftFileSchema,
  submitResource: submitResourceSchema,
  getResource: getResourceSchema,
  relatedResources: relatedResourcesSchema,
  downloadURL: downloadURLSchema,
  listBookmarks: listBookmarksSchema,
  addBookmark: addBookmarkSchema,
  removeBookmark: removeBookmarkSchema,
  addHelpful: addHelpfulSchema,
  removeHelpful: removeHelpfulSchema,
  reportResource: reportResourceSchema,
  search: searchSchema,
  suggestions: suggestionsSchema,
  moderationQueue: moderationQueueSchema,
  escalated: escalatedSchema,
  listReports: listReportsSchema,
  dismissReports: dismissReportsSchema,
  moderationDetail: moderationDetailSchema,
  moderationPreview: moderationPreviewSchema,
  reviewResource: reviewResourceSchema,
  resourceHistory: resourceHistorySchema,
  notifications: notificationsSchema,
  unreadCount: unreadCountSchema,
  readNotification: readNotificationSchema,
  readAllNotifications: readAllNotificationsSchema,
  getPreferences: getPreferencesSchema,
  putPreferences: putPreferencesSchema,
  listFollows: listFollowsSchema,
  follow: followSchema,
  unfollow: unfollowSchema,
  createAdminCampus: createAdminCampusSchema,
  updateAdminCampus: updateAdminCampusSchema,
  createAdminSchool: createAdminSchoolSchema,
  updateAdminSchool: updateAdminSchoolSchema,
  createAdminProgramme: createAdminProgrammeSchema,
  updateAdminProgramme: updateAdminProgrammeSchema,
  createAdminCourse: createAdminCourseSchema,
  updateAdminCourse: updateAdminCourseSchema,
  createAdminInstructor: createAdminInstructorSchema,
  updateAdminInstructor: updateAdminInstructorSchema,
  createAdminResourceType: createAdminResourceTypeSchema,
  updateAdminResourceType: updateAdminResourceTypeSchema,
  createAdminAllowedDomain: createAdminAllowedDomainSchema,
  updateAdminAllowedDomain: updateAdminAllowedDomainSchema,
  createAdminTag: createAdminTagSchema,
  updateAdminTag: updateAdminTagSchema,
  adminDomains: adminDomainsSchema,
  createTerm: createTermSchema,
  createOffering: createOfferingSchema,
  mergeOfferings: mergeOfferingsSchema,
  linkCoursesProgrammes: linkCoursesProgrammesSchema,
  unlinkCoursesProgrammes: unlinkCoursesProgrammesSchema,
  linkCoursesAliases: linkCoursesAliasesSchema,
  unlinkCoursesAliases: unlinkCoursesAliasesSchema,
  linkInstructorsSchools: linkInstructorsSchoolsSchema,
  unlinkInstructorsSchools: unlinkInstructorsSchoolsSchema,
  adminUsers: adminUsersSchema,
  grantRole: grantRoleSchema,
  revokeRole: revokeRoleSchema,
  listRoles: listRolesSchema,
  createRole: createRoleSchema,
  updateRole: updateRoleSchema,
  deleteRole: deleteRoleSchema,
  roleUsers: roleUsersSchema,
  replaceScopes: replaceScopesSchema,
  suspendUser: suspendUserSchema,
  unsuspendUser: unsuspendUserSchema,
  adminSupport: adminSupportSchema,
  reviewSupport: reviewSupportSchema,
  flaggedAccounts: flaggedAccountsSchema,
  requestSuspension: requestSuspensionSchema,
  listSuspensionRequests: listSuspensionRequestsSchema,
  reviewSuspension: reviewSuspensionSchema,
  hiddenResources: hiddenResourcesSchema,
  removeResource: removeResourceSchema,
  noResultQueries: noResultQueriesSchema,
  auditLogs: auditLogsSchema,
  stats: statsSchema,

  allowedDomains: allowedDomainsSchema, register: registerSchema, login: loginSchema, startAzureOAuth: startAzureOAuthSchema, finishAzureOAuth: finishAzureOAuthSchema, refreshSession: refreshSessionSchema, logout: logoutSchema, verifyEmail: verifyEmailSchema, resendVerification: resendVerificationSchema, requestPasswordReset: requestPasswordResetSchema, requestEmailChange: requestEmailChangeSchema, requestReauthentication: requestReauthenticationSchema, changePassword: changePasswordSchema, beforeUserCreated: beforeUserCreatedSchema,
  getMyProfile: getMyProfileSchema, getMyPermissions: getMyPermissionsSchema, upsertMyProfile: upsertMyProfileSchema, changeOwnBatch: changeOwnBatchSchema, getPublicProfile: getPublicProfileSchema, createAvatarUploadURL: createAvatarUploadURLSchema, setAvatar: setAvatarSchema, removeAvatar: removeAvatarSchema, listUserResources: listUserResourcesSchema, createSupport: createSupportSchema, listMySupport: listMySupportSchema,
  listCampuses: listCampusesSchema, listSchools: listSchoolsSchema, listProgrammes: listProgrammesSchema, listCourses: listCoursesSchema, listInstructors: listInstructorsSchema, listTerms: listTermsSchema, listResourceTypes: listResourceTypesSchema, listOfferings: listOfferingsSchema, listTags: listTagsSchema, createTag: createTagSchema, getCourse: getCourseSchema,
  createCatalogueRequest: createCatalogueRequestSchema, listMyCatalogueRequests: listMyCatalogueRequestsSchema, catalogueQueue: catalogueQueueSchema, reviewCatalogueRequest: reviewCatalogueRequestSchema,
  healthz: healthzSchema, readyz: readyzSchema, openapi: openapiSchema, swagger: swaggerSchema,
} as const satisfies Record<string, OperationSchema>;
export type OperationId = keyof typeof schemas;
export type OperationInput<K extends OperationId> = { params: z.output<(typeof schemas)[K]['params']>; query: z.output<(typeof schemas)[K]['query']>; body: z.output<(typeof schemas)[K]['body']> };
export const responseSchemas = Object.fromEntries(Object.entries(schemas).map(([id, schema]) => [id, schema.responses]));
