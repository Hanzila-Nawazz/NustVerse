import 'server-only';
import type { PoolClient } from 'pg';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import type { Campus, School, Programme, Course, CourseDetail, Instructor, Term, ResourceType, CourseOffering, Tag, CatalogueRequest } from '../contracts';
import { effectivePermissions, reviewsByScope, type Actor } from '../auth';
import { AppError } from '../errors';
import { actorTx, audit, listRows, omitNulls } from './context';
const courseFields = 'c.id,c.school_id,s.abbreviation AS school_abbreviation,c.code,c.normalized_code,c.title,c.is_active,c.created_at';
const programmeFields = 'g.id,g.school_id,s.abbreviation AS school_abbreviation,s.campus_id,g.name,g.duration_years,g.is_active,g.created_at';
const requestFields = 'q.id,q.resource_id,q.requester_id,p.display_name AS requester_name,q.programme_id,g.name AS programme_name,q.kind,q.proposed_name,q.proposed_code,q.details,q.status,q.resolved_course_id,q.resolved_instructor_id,q.resolved_term_id,q.resolved_resource_type_id,q.reviewed_by,v.display_name AS reviewer_name,q.reviewed_at,q.review_reason,q.created_at';
const requestFrom = 'FROM public.catalogue_requests q JOIN public.profiles p ON p.id=q.requester_id JOIN public.programmes g ON g.id=q.programme_id LEFT JOIN public.profiles v ON v.id=q.reviewed_by';
type NewEntry = NonNullable<OperationInput<'reviewCatalogueRequest'>['body']['new_entry']>;
/** Adds the requested entry, linked to the request's programme or its school, and returns its id. */
async function addRequestedEntry(tx: PoolClient, actorId: string, request: { kind: string; programme_id: string }, entry: NewEntry, reason: string): Promise<string> {
  const { name, code, season, year } = entry;
  const insert = async (table: string, sql: string, values: unknown[]) => {
    const id = (await tx.query(sql, values)).rows[0].id as string;
    await audit(tx, actorId, table, id, 'created', reason);
    return id;
  };
  if (request.kind === 'term') {
    if (!season || !year) throw new AppError(422, 'validation_error');
    return insert('term', 'INSERT INTO public.terms(season,year) VALUES($1,$2) RETURNING id', [season, year]);
  }
  if (!name) throw new AppError(422, 'validation_error');
  if (request.kind === 'resource_type') return insert('resource_types', 'INSERT INTO public.resource_types(name) VALUES($1) RETURNING id', [name]);
  const school = (await tx.query('SELECT school_id FROM public.programmes WHERE id=$1 FOR SHARE', [request.programme_id])).rows[0].school_id;
  if (request.kind === 'instructor') {
    const id = await insert('instructors', 'INSERT INTO public.instructors(name) VALUES($1) RETURNING id', [name]);
    await tx.query('INSERT INTO public.instructor_schools(instructor_id,school_id) VALUES($1,$2)', [id, school]);
    return id;
  }
  if (!code) throw new AppError(422, 'validation_error');
  const id = await insert('courses', 'INSERT INTO public.courses(school_id,code,title) VALUES($1,$2,$3) RETURNING id', [school, code, name]);
  await tx.query('INSERT INTO public.programme_courses(course_id,programme_id) VALUES($1,$2)', [id, request.programme_id]);
  return id;
}
function active(ctx: RequestContext, include?: boolean) {
  if (include && !ctx.actor?.roles.includes('administrator')) throw new AppError(403, 'forbidden');
  return !include;
}
/** Moderators, administrators and custom roles with catalogue view see every tag; others see shared tags and their own. */
export function seesAllTags(actor: Actor): boolean {
  return actor.roles.includes('administrator') || actor.roles.includes('moderator') || effectivePermissions(actor).modules.catalogue.view;
}
const TAG_CREATE_LIMIT = 20;
const TAG_CREATE_WINDOW = 3600;
export function normaliseTagName(value: string): string { return value.trim().toLowerCase().replace(/\s+/g, ' '); }
function pattern(value: string): string { return `%${value.replace(/[\\%_]/g, '\\$&')}%`; }
async function requestById(tx: PoolClient, id: string): Promise<CatalogueRequest> {
  const { rows } = await tx.query(`SELECT ${requestFields} ${requestFrom} WHERE q.id=$1`, [id]);
  if (!rows[0]) throw new AppError(404, 'not_found');
  return omitNulls(rows[0]) as CatalogueRequest;
}
export const operations = {
  async listCampuses(ctx: RequestContext, input: OperationInput<'listCampuses'>) {
    return actorTx(ctx, 'Verified', true, (tx, actor) => listRows<Campus>(tx, 'SELECT c.id,c.code,c.name,c.city,c.location,c.is_active,c.created_at FROM public.campuses c WHERE (NOT $1 OR c.is_active) ORDER BY c.name,c.id', [active({ ...ctx, actor },input.query.include_inactive)], input.query));
  },
  async listSchools(ctx: RequestContext, input: OperationInput<'listSchools'>) {
    return actorTx(ctx, 'Verified', true, (tx, actor) => listRows<School>(tx, `SELECT s.id,s.campus_id,c.code AS campus_code,s.name,s.abbreviation,s.is_active,s.created_at
      FROM public.schools s JOIN public.campuses c ON c.id=s.campus_id
      WHERE (NOT $1 OR (s.is_active AND c.is_active)) AND ($2::uuid IS NULL OR s.campus_id=$2) ORDER BY s.name,s.id`, [active({ ...ctx, actor },input.query.include_inactive),input.query.campus_id ?? null], input.query));
  },
  async listProgrammes(ctx: RequestContext, input: OperationInput<'listProgrammes'>) {
    return actorTx(ctx, 'Verified', true, (tx, actor) => listRows<Programme>(tx, `SELECT ${programmeFields} FROM public.programmes g JOIN public.schools s ON s.id=g.school_id JOIN public.campuses c ON c.id=s.campus_id
      WHERE (NOT $1 OR (g.is_active AND s.is_active AND c.is_active)) AND ($2::uuid IS NULL OR g.school_id=$2) ORDER BY g.name,g.id`, [active({ ...ctx, actor },input.query.include_inactive),input.query.school_id ?? null],input.query));
  },
  async listCourses(ctx: RequestContext, input: OperationInput<'listCourses'>) {
    const q = input.query;
    return actorTx(ctx, 'Student', true, (tx, actor) => listRows<Course>(tx, `SELECT ${courseFields} FROM public.courses c JOIN public.schools s ON s.id=c.school_id JOIN public.campuses a ON a.id=s.campus_id
      WHERE (NOT $1 OR (c.is_active AND s.is_active AND a.is_active)) AND ($2::uuid IS NULL OR c.school_id=$2)
      AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM public.programme_courses pc JOIN public.programmes g ON g.id=pc.programme_id WHERE pc.course_id=c.id AND pc.programme_id=$3 AND (NOT $1 OR g.is_active)))
      AND ($4::text IS NULL OR c.title ILIKE $4 OR c.normalized_code=upper(regexp_replace($5,'[[:space:]-]+','','g')) OR EXISTS(SELECT 1 FROM public.course_aliases ca WHERE ca.course_id=c.id AND (ca.alias ILIKE $4 OR upper(regexp_replace(ca.alias,'[[:space:]-]+','','g'))=upper(regexp_replace($5,'[[:space:]-]+','','g')))))
      ORDER BY c.code,c.id`, [active({ ...ctx, actor },q.include_inactive),q.school_id ?? null,q.programme_id ?? null,q.q ? pattern(q.q) : null,q.q ?? null],q));
  },
  async listInstructors(ctx: RequestContext, input: OperationInput<'listInstructors'>) {
    const q = input.query;
    return actorTx(ctx, 'Student', true, (tx, actor) => listRows<Instructor>(tx, `SELECT i.id,i.name,i.description,i.is_active,i.created_at,
      ARRAY(SELECT school_id FROM public.instructor_schools WHERE instructor_id=i.id ORDER BY school_id) AS school_ids
      FROM public.instructors i WHERE (NOT $1 OR i.is_active) AND ($2::uuid IS NULL OR EXISTS(SELECT 1 FROM public.instructor_schools x JOIN public.schools s ON s.id=x.school_id JOIN public.campuses c ON c.id=s.campus_id WHERE x.instructor_id=i.id AND x.school_id=$2 AND (NOT $1 OR (s.is_active AND c.is_active))))
      AND ($3::text IS NULL OR i.name ILIKE $3) ORDER BY i.name,i.id`, [active({ ...ctx, actor },q.include_inactive),q.school_id ?? null,q.q ? pattern(q.q) : null],q));
  },
  async listTerms(ctx: RequestContext, input: OperationInput<'listTerms'>) {
    return actorTx(ctx, 'Student', true, tx => listRows<Term>(tx, 'SELECT id,season,year,created_at FROM public.terms ORDER BY year DESC,season,id', [],input.query));
  },
  async listResourceTypes(ctx: RequestContext, input: OperationInput<'listResourceTypes'>) {
    return actorTx(ctx, 'Student', true, (tx, actor) => listRows<ResourceType>(tx, 'SELECT id,name,description,is_active,created_at FROM public.resource_types WHERE (NOT $1 OR is_active) ORDER BY name,id', [active({ ...ctx, actor },input.query.include_inactive)],input.query));
  },
  async listOfferings(ctx: RequestContext, input: OperationInput<'listOfferings'>) {
    const q = input.query;
    return actorTx(ctx, 'Student', true, (tx, actor) => listRows<CourseOffering>(tx, `SELECT o.id,o.course_id,c.code AS course_code,c.title AS course_title,o.term_id,t.season AS term_season,t.year AS term_year,o.instructor_id,i.name AS instructor_name,o.created_at
      FROM public.course_offerings o JOIN public.courses c ON c.id=o.course_id JOIN public.schools s ON s.id=c.school_id JOIN public.campuses a ON a.id=s.campus_id
      LEFT JOIN public.terms t ON t.id=o.term_id LEFT JOIN public.instructors i ON i.id=o.instructor_id
      WHERE (NOT $4 OR (c.is_active AND s.is_active AND a.is_active AND (o.instructor_id IS NULL OR i.is_active)))
      AND ($1::uuid IS NULL OR o.course_id=$1) AND ($2::uuid IS NULL OR o.term_id=$2) AND ($3::uuid IS NULL OR o.instructor_id=$3)
      ORDER BY t.year DESC NULLS LAST,t.season NULLS LAST,c.code,i.name NULLS LAST,o.id`, [q.course_id ?? null,q.term_id ?? null,q.instructor_id ?? null,active({ ...ctx, actor },q.include_inactive)],q));
  },
  async listTags(ctx: RequestContext, input: OperationInput<'listTags'>) {
    // Students see administrator or seeded tags plus their own; staff see every tag.
    return actorTx(ctx, 'Student', true, (tx, actor) => listRows<Tag>(tx, 'SELECT id,name,is_active,created_at FROM public.tags WHERE (NOT $1 OR is_active) AND ($2::text IS NULL OR name ILIKE $2) AND ($3 OR created_by IS NULL OR created_by=$4) ORDER BY name,id', [active({ ...ctx, actor },input.query.include_inactive),input.query.q ? pattern(input.query.q) : null,seesAllTags(actor),actor.id],input.query));
  },
  async createTag(ctx: RequestContext, input: OperationInput<'createTag'>) {
    if (!ctx.actor) throw new AppError(401, 'unauthorized');
    // Per-student cap on tag creation, on top of the role bucket applied by apiRoute.
    await ctx.deps.rateLimit(`tags:${ctx.actor.id}`, TAG_CREATE_LIMIT, TAG_CREATE_WINDOW);
    const name = normaliseTagName(input.body.name);
    return actorTx(ctx, 'Student', false, async (tx, actor) => {
      const inserted = await tx.query('INSERT INTO public.tags(name,created_by) VALUES($1,$2) ON CONFLICT ((lower(name))) DO NOTHING RETURNING id,name,is_active,created_at', [name, actor.id]);
      const row = inserted.rows[0] ?? (await tx.query('SELECT id,name,is_active,created_at FROM public.tags WHERE lower(name)=lower($1)', [name])).rows[0];
      if (!row) throw new AppError(409, 'conflict');
      if (!row.is_active) throw new AppError(409, 'tag_inactive');
      return omitNulls(row) as Tag;
    });
  },
  async getCourse(ctx: RequestContext, input: OperationInput<'getCourse'>): Promise<CourseDetail> {
    return actorTx(ctx, 'Student', true, async (tx, actor) => {
      const { rows } = await tx.query(`SELECT ${courseFields} FROM public.courses c JOIN public.schools s ON s.id=c.school_id JOIN public.campuses a ON a.id=s.campus_id
        WHERE c.id=$1 AND ($2 OR (c.is_active AND s.is_active AND a.is_active))`, [input.params.id,actor.roles.includes('administrator')]);
      if (!rows[0]) throw new AppError(404, 'not_found');
      const aliases = (await tx.query('SELECT id,course_id,alias,created_at FROM public.course_aliases WHERE course_id=$1 ORDER BY alias,id', [input.params.id])).rows;
      const programmes = (await tx.query(`SELECT ${programmeFields} FROM public.programme_courses pc JOIN public.programmes g ON g.id=pc.programme_id JOIN public.schools s ON s.id=g.school_id JOIN public.campuses a ON a.id=s.campus_id WHERE pc.course_id=$1 AND ($2 OR (g.is_active AND s.is_active AND a.is_active)) ORDER BY g.name,g.id`, [input.params.id,actor.roles.includes('administrator')])).rows;
      return omitNulls({ ...rows[0], aliases, programmes }) as CourseDetail;
    });
  },
  async createCatalogueRequest(ctx: RequestContext, input: OperationInput<'createCatalogueRequest'>) {
    const b = input.body;
    return actorTx(ctx, 'Student', false, async (tx, actor) => {
      let id: string;
      if (b.resource_id) {
        const own = await tx.query('SELECT id FROM public.resources WHERE id=$1 AND uploader_id=$2 FOR UPDATE', [b.resource_id, actor.id]);
        if (!own.rows.length) throw new AppError(404, 'not_found');
        id = (await tx.query('SELECT app_private.request_contribution_option($1,$2,$3,$4,$5) AS id', [actor.id,b.resource_id,b.kind,b.proposed_name,b.proposed_code ?? null])).rows[0].id;
        if (b.details) await tx.query('UPDATE public.catalogue_requests SET details=$2 WHERE id=$1', [id,b.details]);
      } else {
        id = (await tx.query(`INSERT INTO public.catalogue_requests(requester_id,programme_id,kind,proposed_name,proposed_code,details)
          SELECT id,programme_id,$2,$3,$4,$5 FROM public.profiles WHERE id=$1 RETURNING id`, [actor.id,b.kind,b.proposed_name,b.proposed_code ?? null,b.details ?? null])).rows[0].id;
      }
      return requestById(tx,id);
    });
  },
  async listMyCatalogueRequests(ctx: RequestContext, input: OperationInput<'listMyCatalogueRequests'>) {
    return actorTx(ctx, 'Student', true, (tx, actor) => listRows<CatalogueRequest>(tx, `SELECT ${requestFields} ${requestFrom} WHERE q.requester_id=$1 AND ($2::uuid IS NULL OR q.resource_id=$2) ORDER BY q.created_at DESC,q.id DESC`, [actor.id,input.query.resource_id ?? null],input.query));
  },
  async catalogueQueue(ctx: RequestContext, input: OperationInput<'catalogueQueue'>) {
    const q = input.query;
    return actorTx(ctx, 'Reviewer', true, (tx, actor) => listRows<CatalogueRequest>(tx, `SELECT ${requestFields} ${requestFrom}
      WHERE ($2 OR ($3 AND EXISTS(SELECT 1 FROM public.moderator_scopes sc WHERE sc.user_id=$1 AND sc.programme_id=q.programme_id)))
      AND ($4::text IS NULL OR q.status=$4) AND ($5::uuid IS NULL OR q.programme_id=$5) AND ($6::text IS NULL OR q.kind=$6)
      ORDER BY q.status NOT IN ('pending_moderator','pending_admin'),CASE WHEN q.reviewed_at IS NULL OR q.status='pending_admin' THEN q.created_at END,q.reviewed_at DESC,q.id`, [actor.id,actor.roles.includes('administrator'),reviewsByScope(actor),q.status ?? null,q.programme_id ?? null,q.kind ?? null],q));
  },
  async reviewCatalogueRequest(ctx: RequestContext, input: OperationInput<'reviewCatalogueRequest'>) {
    return actorTx(ctx, 'Reviewer', false, async (tx, actor) => {
      const q = (await tx.query('SELECT id,kind,programme_id,status,requester_id FROM public.catalogue_requests WHERE id=$1 FOR UPDATE', [input.params.id])).rows[0];
      if (!q) throw new AppError(404, 'not_found');
      const b = input.body;
      // Match helper stages before touching the resolution row. Administrators may decide at either stage,
      // so a programme without a moderator never blocks a request.
      const open = ['pending_moderator','pending_admin'].includes(q.status);
      const decides = open && actor.roles.includes('administrator') && ['approved','rejected'].includes(b.decision);
      // A moderator only checks someone else's request and sends it on; the final decision is the administrator's (CAT5).
      const screens = q.status === 'pending_moderator' && b.decision === 'pending_admin' && q.requester_id !== actor.id && reviewsByScope(actor) && actor.scopes.some(s => s.programme_id === q.programme_id);
      if (!decides && !screens) throw new AppError(403,'forbidden');
      let resolvedId = b.resolved_id ?? null;
      if (b.new_entry) resolvedId = await addRequestedEntry(tx, actor.id, q, b.new_entry, b.reason ?? 'Added from a catalogue request');
      if (b.decision === 'approved') {
        const checks: Record<string,string> = {
          course: `SELECT c.id FROM public.courses c JOIN public.schools s ON s.id=c.school_id JOIN public.campuses a ON a.id=s.campus_id JOIN public.programme_courses pc ON pc.course_id=c.id JOIN public.programmes g ON g.id=pc.programme_id WHERE c.id=$1 AND g.id=$2 AND c.is_active AND s.is_active AND a.is_active AND g.is_active FOR SHARE OF c,s,a,g,pc`,
          instructor: `SELECT i.id FROM public.instructors i JOIN public.instructor_schools x ON x.instructor_id=i.id JOIN public.schools s ON s.id=x.school_id JOIN public.campuses a ON a.id=s.campus_id JOIN public.programmes g ON g.school_id=s.id WHERE i.id=$1 AND g.id=$2 AND i.is_active AND s.is_active AND a.is_active AND g.is_active FOR SHARE OF i,x,s,a,g`,
          term: 'SELECT id FROM public.terms WHERE id=$1 AND $2::uuid IS NOT NULL FOR SHARE',
          resource_type: 'SELECT id FROM public.resource_types WHERE id=$1 AND is_active AND $2::uuid IS NOT NULL FOR SHARE',
        };
        if (!checks[q.kind] || !(await tx.query(checks[q.kind], [resolvedId,q.programme_id])).rows.length) throw new AppError(422,'invalid_catalogue_resolution');
      }
      await tx.query('SELECT app_private.review_catalogue_request($1,$2,$3,$4,$5)', [actor.id,input.params.id,b.decision,b.reason ?? null,resolvedId]);
      return requestById(tx,input.params.id);
    });
  },
};
