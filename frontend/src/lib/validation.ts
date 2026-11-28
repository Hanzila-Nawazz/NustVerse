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
const role = z.enum(['student', 'moderator', 'administrator']);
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
  id: uuid, email: z.email(), email_verified: z.boolean(), has_profile: z.boolean(), is_profile_complete: z.boolean(), display_name: z.string(),
  campus_id: uuid.optional(), campus_code: optText, campus_name: optText, school_id: uuid.optional(), school_abbreviation: optText, school_name: optText, programme_id: uuid.optional(), programme_name: optText, admission_year: year.optional(), year_tag: optText,
  section: optText, residence: residence.optional(), show_section: z.boolean(), show_residence: z.boolean(), batch_self_changes: z.number().int().min(0).max(1), is_suspended: z.boolean(), suspended_at: timestamp.optional(), suspension_reason: optText,
  roles: z.array(role), moderator_scopes: z.array(scopeSchema).optional(), created_at: timestamp.optional(), updated_at: timestamp.optional(),
}) satisfies z.ZodType<DTO.MyProfile>;
export const publicProfileSchema = z.object({ id: uuid, display_name: z.string(), campus_id: uuid.optional(), campus_code: optText, school_id: uuid.optional(), school_abbreviation: optText, programme_id: uuid.optional(), programme_name: optText, admission_year: year.optional(), year_tag: optText, section: optText, residence: residence.optional(), published_resource_count: z.number().int().nonnegative(), helpful_vote_total: z.number().int().nonnegative() }) satisfies z.ZodType<DTO.PublicProfile>;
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
export const catalogueRequestSchema = z.object({ ...base, resource_id: uuid.optional(), requester_id: uuid, requester_name: optText, programme_id: uuid, programme_name: optText, kind, proposed_name: z.string(), proposed_code: optText, details: optText, status: requestStatus, resolved_course_id: uuid.optional(), resolved_instructor_id: uuid.optional(), resolved_term_id: uuid.optional(), resolved_resource_type_id: uuid.optional(), reviewed_by: uuid.optional(), reviewed_at: timestamp.optional(), review_reason: optText }) satisfies z.ZodType<DTO.CatalogueRequest>;
export const supportRequestSchema = z.object({ ...base, user_id: uuid, category: z.enum(['batch_correction', 'account_issue', 'feedback', 'other']), requested_year: year.optional(), reason: z.string(), status: z.enum(['pending', 'approved', 'rejected']), reviewed_by: uuid.optional(), review_reason: optText, reviewed_at: timestamp.optional() }) satisfies z.ZodType<DTO.SupportRequest>;
const resourceStatus = z.enum(['draft', 'processing', 'pending_review', 'published', 'changes_requested', 'rejected', 'hidden', 'archived', 'check_failed']);
export const contributionSummarySchema = z.object({ id: uuid, title: optText, status: resourceStatus, course_code: optText, course_title: optText, resource_type_name: optText, updated_at: timestamp, published_at: timestamp.optional() }) satisfies z.ZodType<DTO.ContributionSummary>;
export const sessionTokensSchema = z.object({ access_token: z.string(), refresh_token: z.string(), expires_in: z.number().positive(), token_type: z.literal('bearer'), user: z.object({ id: uuid, email_verified: z.boolean() }) }) satisfies z.ZodType<DTO.SessionTokens>;
export const listSchema = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), pagination: z.object({ page: z.number().int(), per_page: z.number().int(), total: z.number().int().optional(), has_more: z.boolean() }) });
export interface OperationSchema { params: z.ZodType; query: z.ZodType; body: z.ZodType; responses: Record<number, z.ZodType> }
function op<T extends z.ZodType, Q extends z.ZodType = typeof empty, B extends z.ZodType = typeof noBody, P extends z.ZodType = typeof empty>(response: T, status = 200, query: Q = empty as unknown as Q, body: B = noBody as unknown as B, params: P = empty as unknown as P) {
  return { params, query, body, responses: { [status]: response } };
}
const verification = z.object({ verification_required: z.literal(true) });
const email = z.email().max(254).transform(v => v.toLowerCase());
export const allowedDomainsSchema = op(z.object({ domains: z.array(z.string()) }));
export const registerSchema = op(verification, 202, empty, z.strictObject({ email, password: z.string().min(8).max(128).regex(/[A-Za-z]/).regex(/[0-9]/) }));
export const loginSchema = op(sessionTokensSchema, 200, empty, z.strictObject({ email, password: z.string().min(1).max(128) }));
export const refreshSessionSchema = op(sessionTokensSchema, 200, empty, z.strictObject({ refresh_token: text(8192) }));
export const logoutSchema = op(z.undefined(), 204);
export const verifyEmailSchema = op(sessionTokensSchema, 200, empty, z.strictObject({ token_hash: text(4096), type: z.literal('signup') }));
export const resendVerificationSchema = op(verification, 202, empty, z.strictObject({ email }));
export const beforeUserCreatedSchema = op(empty, 200, empty, hookPayloadSchema);
export const getMyProfileSchema = op(myProfileSchema);
export const upsertMyProfileSchema = op(myProfileSchema, 200, empty, z.strictObject({ display_name: text(120), programme_id: uuid.optional(), admission_year: year.optional(), section: text(30).nullable().optional(), residence: residence.nullable().optional(), show_section: z.boolean(), show_residence: z.boolean() }));
export const changeOwnBatchSchema = op(myProfileSchema, 200, empty, z.strictObject({ admission_year: year }));
export const getPublicProfileSchema = op(publicProfileSchema, 200, empty, noBody, z.strictObject({ id: uuid }));
export const listUserResourcesSchema = op(listSchema(contributionSummarySchema), 200, z.strictObject(page), noBody, z.strictObject({ id: uuid }));
export const createSupportSchema = op(supportRequestSchema, 201, empty, z.strictObject({ category: supportRequestSchema.shape.category, requested_year: year.optional(), reason: text(2000) }).refine(v => (v.category === 'batch_correction') === (v.requested_year !== undefined), { path: ['requested_year'], message: 'Category and year must agree' }));
export const listMySupportSchema = op(listSchema(supportRequestSchema), 200, z.strictObject(page));
export const listCampusesSchema = op(listSchema(campusSchema), 200, z.strictObject(activePage));
export const listSchoolsSchema = op(listSchema(schoolSchema), 200, z.strictObject({ ...activePage, campus_id: uuid.optional() }));
export const listProgrammesSchema = op(listSchema(programmeSchema), 200, z.strictObject({ ...activePage, school_id: uuid.optional() }));
export const listCoursesSchema = op(listSchema(courseSchema), 200, z.strictObject({ ...activePage, school_id: uuid.optional(), programme_id: uuid.optional(), q: text(200).optional() }));
export const listInstructorsSchema = op(listSchema(instructorSchema), 200, z.strictObject({ ...activePage, school_id: uuid.optional(), q: text(200).optional() }));
export const listTermsSchema = op(listSchema(termSchema), 200, z.strictObject(page));
export const listResourceTypesSchema = op(listSchema(resourceTypeSchema), 200, z.strictObject(activePage));
export const listOfferingsSchema = op(listSchema(offeringSchema), 200, z.strictObject({ ...page, course_id: uuid.optional(), term_id: uuid.optional(), instructor_id: uuid.optional() }));
export const listTagsSchema = op(listSchema(tagSchema), 200, z.strictObject({ ...activePage, q: text(200).optional() }));
export const getCourseSchema = op(courseDetailSchema, 200, empty, noBody, z.strictObject({ id: uuid }));
export const createCatalogueRequestSchema = op(catalogueRequestSchema, 201, empty, z.strictObject({ resource_id: uuid.optional(), kind, proposed_name: text(200), proposed_code: text(80).regex(/^[A-Za-z0-9][A-Za-z0-9\s-]*$/).optional(), details: text(10000).optional() }));
export const listMyCatalogueRequestsSchema = op(listSchema(catalogueRequestSchema), 200, z.strictObject({ ...page, resource_id: uuid.optional() }));
export const catalogueQueueSchema = op(listSchema(catalogueRequestSchema), 200, z.strictObject({ ...page, status: requestStatus.optional(), programme_id: uuid.optional(), kind: kind.optional() }));
export const reviewCatalogueRequestSchema = op(catalogueRequestSchema, 200, empty, z.strictObject({ decision: z.enum(['pending_admin', 'approved', 'rejected']), reason: text(2000), resolved_id: uuid.optional() }).refine(v => (v.decision === 'approved') === (v.resolved_id !== undefined), { path: ['resolved_id'], message: 'Approval requires a resolution only' }), z.strictObject({ id: uuid }));
export const healthzSchema = op(z.object({ status: z.literal('ok') }));
export const readyzSchema = op(z.object({ status: z.literal('ready') }));
export const openapiSchema = op(z.record(z.string(), z.unknown()));
export const swaggerSchema = op(z.string());
export const schemas = {
  allowedDomains: allowedDomainsSchema, register: registerSchema, login: loginSchema, refreshSession: refreshSessionSchema, logout: logoutSchema, verifyEmail: verifyEmailSchema, resendVerification: resendVerificationSchema, beforeUserCreated: beforeUserCreatedSchema,
  getMyProfile: getMyProfileSchema, upsertMyProfile: upsertMyProfileSchema, changeOwnBatch: changeOwnBatchSchema, getPublicProfile: getPublicProfileSchema, listUserResources: listUserResourcesSchema, createSupport: createSupportSchema, listMySupport: listMySupportSchema,
  listCampuses: listCampusesSchema, listSchools: listSchoolsSchema, listProgrammes: listProgrammesSchema, listCourses: listCoursesSchema, listInstructors: listInstructorsSchema, listTerms: listTermsSchema, listResourceTypes: listResourceTypesSchema, listOfferings: listOfferingsSchema, listTags: listTagsSchema, getCourse: getCourseSchema,
  createCatalogueRequest: createCatalogueRequestSchema, listMyCatalogueRequests: listMyCatalogueRequestsSchema, catalogueQueue: catalogueQueueSchema, reviewCatalogueRequest: reviewCatalogueRequestSchema,
  healthz: healthzSchema, readyz: readyzSchema, openapi: openapiSchema, swagger: swaggerSchema,
} as const satisfies Record<string, OperationSchema>;
export type OperationId = keyof typeof schemas;
export type OperationInput<K extends OperationId> = { params: z.output<(typeof schemas)[K]['params']>; query: z.output<(typeof schemas)[K]['query']>; body: z.output<(typeof schemas)[K]['body']> };
export const responseSchemas = Object.fromEntries(Object.entries(schemas).map(([id, schema]) => [id, schema.responses]));
