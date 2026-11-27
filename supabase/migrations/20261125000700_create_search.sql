-- SRCH1-9. Keep indexed documents synchronized with their source rows.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE TABLE public.resource_search_documents (
    resource_id uuid PRIMARY KEY REFERENCES public.resources(id) ON DELETE CASCADE,
    title text NOT NULL,
    course_title text NOT NULL,
    document tsvector NOT NULL
);
CREATE INDEX resource_search_document_idx ON public.resource_search_documents USING gin(document);
CREATE INDEX resource_search_title_idx ON public.resource_search_documents USING gin(title extensions.gin_trgm_ops);
CREATE INDEX resource_search_course_idx ON public.resource_search_documents USING gin(course_title extensions.gin_trgm_ops);
CREATE TABLE public.search_no_results (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    query text NOT NULL CHECK (length(btrim(query)) BETWEEN 1 AND 200),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION app_private.refresh_resource_search(resource_uuid uuid) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    INSERT INTO public.resource_search_documents(resource_id, title, course_title, document)
    SELECT r.id, r.title, c.title,
        setweight(to_tsvector('simple', r.title || ' ' || c.code || ' ' || c.normalized_code), 'A')
        || setweight(to_tsvector('simple', concat_ws(' ', c.title, i.name,
            (SELECT string_agg(a.alias, ' ') FROM public.course_aliases a WHERE a.course_id = c.id))), 'B')
        || setweight(to_tsvector('simple', concat_ws(' ', r.description,
            (SELECT string_agg(t.name, ' ') FROM public.resource_tags rt
             JOIN public.tags t ON t.id = rt.tag_id WHERE rt.resource_id = r.id))), 'C')
        || setweight(to_tsvector('simple', coalesce(
            (SELECT string_agg(left(f.extracted_text, 20000), ' ') FROM public.resource_files f
             WHERE f.revision_id = r.current_revision_id AND f.check_status = 'passed'), '')), 'D')
    FROM public.resources r JOIN public.course_offerings o ON o.id = r.offering_id
    JOIN public.courses c ON c.id = o.course_id
    LEFT JOIN public.instructors i ON i.id = o.instructor_id
    WHERE r.id = resource_uuid AND r.status = 'published'
    ON CONFLICT (resource_id) DO UPDATE SET title = excluded.title,
        course_title = excluded.course_title, document = excluded.document;
    IF NOT FOUND THEN
        DELETE FROM public.resource_search_documents WHERE resource_id = resource_uuid;
    END IF;
END;
$$;

CREATE FUNCTION app_private.refresh_affected_search() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    before_row jsonb;
    after_row jsonb;
    resource_uuid uuid;
BEGIN
    IF TG_OP <> 'INSERT' THEN before_row := to_jsonb(OLD); END IF;
    IF TG_OP <> 'DELETE' THEN after_row := to_jsonb(NEW); END IF;
    IF TG_TABLE_NAME = 'resources' THEN
        PERFORM app_private.refresh_resource_search(NEW.id);
        RETURN NULL;
    END IF;
    FOR resource_uuid IN
        SELECT r.id FROM public.resources r JOIN public.course_offerings o ON o.id = r.offering_id
        WHERE r.status = 'published' AND CASE TG_TABLE_NAME
            WHEN 'course_offerings' THEN o.id = (after_row->>'id')::uuid
            WHEN 'courses' THEN o.course_id = (after_row->>'id')::uuid
            WHEN 'instructors' THEN o.instructor_id = (after_row->>'id')::uuid
            WHEN 'course_aliases' THEN o.course_id IN ((before_row->>'course_id')::uuid, (after_row->>'course_id')::uuid)
            WHEN 'resource_tags' THEN r.id IN ((before_row->>'resource_id')::uuid, (after_row->>'resource_id')::uuid)
            WHEN 'resource_files' THEN r.current_revision_id IN ((before_row->>'revision_id')::uuid, (after_row->>'revision_id')::uuid)
            WHEN 'tags' THEN EXISTS (SELECT 1 FROM public.resource_tags rt
                WHERE rt.resource_id = r.id AND rt.tag_id = (after_row->>'id')::uuid)
            ELSE false END
        ORDER BY r.id
    LOOP
        PERFORM app_private.refresh_resource_search(resource_uuid);
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE TRIGGER resources_search AFTER INSERT OR UPDATE OF status, title, description, offering_id, current_revision_id ON public.resources
FOR EACH ROW EXECUTE FUNCTION app_private.refresh_affected_search();
CREATE TRIGGER courses_search AFTER UPDATE OF title, code ON public.courses
FOR EACH ROW EXECUTE FUNCTION app_private.refresh_affected_search();
CREATE TRIGGER offerings_search AFTER UPDATE OF course_id, instructor_id ON public.course_offerings
FOR EACH ROW EXECUTE FUNCTION app_private.refresh_affected_search();
CREATE TRIGGER instructors_search AFTER UPDATE OF name ON public.instructors
FOR EACH ROW EXECUTE FUNCTION app_private.refresh_affected_search();
CREATE TRIGGER aliases_search AFTER INSERT OR UPDATE OR DELETE ON public.course_aliases
FOR EACH ROW EXECUTE FUNCTION app_private.refresh_affected_search();
CREATE TRIGGER resource_tags_search AFTER INSERT OR DELETE ON public.resource_tags
FOR EACH ROW EXECUTE FUNCTION app_private.refresh_affected_search();
CREATE TRIGGER tags_search AFTER UPDATE OF name ON public.tags
FOR EACH ROW EXECUTE FUNCTION app_private.refresh_affected_search();
CREATE TRIGGER resource_files_search AFTER INSERT OR UPDATE OF extracted_text, check_status, revision_id OR DELETE ON public.resource_files
FOR EACH ROW EXECUTE FUNCTION app_private.refresh_affected_search();
SELECT app_private.refresh_resource_search(id) FROM public.resources WHERE status = 'published';

CREATE FUNCTION app_private.search_resources(
    query_text text, actor uuid, school_filter uuid DEFAULT NULL, programme_filter uuid DEFAULT NULL,
    course_filter uuid DEFAULT NULL, instructor_filter uuid DEFAULT NULL, type_filter uuid DEFAULT NULL,
    term_filter uuid DEFAULT NULL, format_filter text DEFAULT NULL, sort_by text DEFAULT 'relevance',
    page_number integer DEFAULT 1
) RETURNS TABLE(resource_id uuid, score double precision, helpful bigint, published_at timestamptz)
LANGUAGE sql STABLE SET search_path = '' AS $$
    WITH q AS (
        SELECT websearch_to_tsquery('simple',
            regexp_replace(btrim(left(query_text, 200)), U&'\\m([A-Za-z]{2,})[ -]+([0-9]{2,})\\M', '\1\2', 'g')
        ) AS terms, btrim(left(query_text, 200)) AS raw
    ), eligible AS NOT MATERIALIZED (
        SELECT r.id, r.published_at, r.offering_id, o.course_id, d.document, d.title, d.course_title
        FROM public.resource_search_documents d JOIN public.resources r ON r.id = d.resource_id
        JOIN public.course_offerings o ON o.id = r.offering_id JOIN public.courses c ON c.id = o.course_id
        WHERE r.status = 'published' AND app_private.is_active_student(actor)
          AND (school_filter IS NULL OR c.school_id = school_filter)
          AND (course_filter IS NULL OR c.id = course_filter)
          AND (instructor_filter IS NULL OR o.instructor_id = instructor_filter)
          AND (type_filter IS NULL OR r.resource_type_id = type_filter)
          AND (term_filter IS NULL OR o.term_id = term_filter)
          AND (programme_filter IS NULL OR EXISTS (SELECT 1 FROM public.programme_courses pc
              WHERE pc.programme_id = programme_filter AND pc.course_id = c.id))
          AND (format_filter IS NULL OR EXISTS (SELECT 1 FROM public.resource_files f WHERE f.revision_id = r.current_revision_id
              AND f.detected_format = format_filter AND f.check_status = 'passed' AND f.storage_state = 'clean'))
    ), exact AS (
        SELECT e.*, ts_rank(e.document, q.terms)::double precision AS rank
        FROM eligible e CROSS JOIN q WHERE e.document @@ q.terms
    ), matches AS (
        SELECT * FROM exact
        UNION ALL
        SELECT e.*, greatest(extensions.similarity(e.title, q.raw),
            extensions.similarity(e.course_title, q.raw))::double precision AS rank
        FROM eligible e CROSS JOIN q
        WHERE length(q.raw) >= 2 AND (SELECT count(*) FROM exact) < 5
            AND NOT (e.document @@ q.terms)
            AND (e.title OPERATOR(extensions.%) q.raw OR e.course_title OPERATOR(extensions.%) q.raw)
    ), ranked AS (
        SELECT m.id, m.published_at, votes.total,
            m.rank + least(votes.total, 50) * 0.002
            + CASE WHEN m.published_at >= now() - interval '1 year' THEN 0.02 ELSE 0 END
            + CASE WHEN EXISTS (SELECT 1 FROM public.profiles p JOIN public.programme_courses pc ON pc.programme_id = p.programme_id
                WHERE p.id = actor AND pc.course_id = m.course_id) THEN 0.05 ELSE 0 END AS score
        FROM matches m CROSS JOIN LATERAL (SELECT count(*) AS total FROM public.helpful_votes v WHERE v.resource_id = m.id) votes
    )
    SELECT id, score, total, published_at FROM ranked
    ORDER BY CASE WHEN sort_by = 'newest' THEN published_at END DESC NULLS LAST,
             CASE WHEN sort_by = 'helpful' THEN total END DESC NULLS LAST,
             score DESC, published_at DESC, id
    LIMIT 20 OFFSET ((greatest(page_number, 1)::bigint - 1) * 20);
$$;

ALTER TABLE public.resource_search_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_no_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.resource_search_documents, public.search_no_results FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
