-- Search pages report how many resources match, so Browse can show "1 to 20 of 37"
-- and numbered pages. Same ranking and filters as before; one extra output column.
BEGIN;

DROP FUNCTION app_private.search_resources(text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,integer);

CREATE FUNCTION app_private.search_resources(
    query_text text, actor uuid, school_filter uuid DEFAULT NULL, programme_filter uuid DEFAULT NULL,
    course_filter uuid DEFAULT NULL, instructor_filter uuid DEFAULT NULL, type_filter uuid DEFAULT NULL,
    term_filter uuid DEFAULT NULL, format_filter text DEFAULT NULL, sort_by text DEFAULT 'relevance',
    page_number integer DEFAULT 1
) RETURNS TABLE(resource_id uuid, score double precision, helpful bigint, published_at timestamptz,
    match_total bigint)
LANGUAGE sql STABLE SET search_path = '' AS $$
    WITH q AS (
        SELECT websearch_to_tsquery('simple',
            regexp_replace(btrim(left(query_text, 200)), U&'\\m([A-Za-z]{2,})[ -]+([0-9]{2,})\\M', '\1\2', 'g')
        ) AS terms, btrim(left(query_text, 200)) AS raw
    ), policy AS MATERIALIZED (
        SELECT ARRAY[app_private.setting('search.content_weight')::real, app_private.setting('search.metadata_weight')::real,
                     app_private.setting('search.course_weight')::real, app_private.setting('search.title_weight')::real] AS weights,
               app_private.setting('search.fallback_below')::integer AS fallback_below,
               app_private.setting('search.trigram_min')::real AS trigram_min,
               app_private.setting('search.helpful_cap')::integer AS helpful_cap,
               app_private.setting('search.helpful_weight')::numeric AS helpful_weight,
               app_private.setting('search.recent_days')::integer AS recent_days,
               app_private.setting('search.recent_boost')::numeric AS recent_boost,
               app_private.setting('search.programme_boost')::numeric AS programme_boost,
               app_private.setting('search.page_size')::integer AS page_size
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
        SELECT e.*, ts_rank((SELECT weights FROM policy), e.document, q.terms)::double precision AS rank
        FROM eligible e CROSS JOIN q WHERE q.raw<>'' AND e.document @@ q.terms
        UNION ALL
        SELECT e.*, 0::double precision AS rank FROM eligible e CROSS JOIN q WHERE q.raw=''
    ), matches AS (
        SELECT * FROM exact
        UNION ALL
        SELECT e.*, greatest(extensions.similarity(e.title, q.raw),
            extensions.similarity(e.course_title, q.raw))::double precision AS rank
        FROM eligible e CROSS JOIN q
        WHERE length(q.raw) >= 2 AND (SELECT count(*) FROM exact) < (SELECT fallback_below FROM policy)
            AND NOT (e.document @@ q.terms)
            AND (e.title OPERATOR(extensions.%) q.raw OR e.course_title OPERATOR(extensions.%) q.raw)
            AND greatest(extensions.similarity(e.title,q.raw),extensions.similarity(e.course_title,q.raw)) >= (SELECT trigram_min FROM policy)
    ), ranked AS (
        SELECT m.id, m.published_at, votes.total,
            m.rank + least(votes.total, p.helpful_cap) * p.helpful_weight
            + CASE WHEN m.published_at >= now() - make_interval(days => p.recent_days) THEN p.recent_boost ELSE 0 END
            + CASE WHEN EXISTS (SELECT 1 FROM public.profiles pr JOIN public.programme_courses pc ON pc.programme_id = pr.programme_id
                WHERE pr.id = actor AND pc.course_id = m.course_id) THEN p.programme_boost ELSE 0 END AS score
        FROM matches m CROSS JOIN policy p CROSS JOIN LATERAL (SELECT count(*) AS total FROM public.helpful_votes v WHERE v.resource_id = m.id) votes
    )
    -- The window count runs before LIMIT/OFFSET: every row carries the full match count.
    SELECT id, score, total, published_at, count(*) OVER () AS match_total FROM ranked
    ORDER BY CASE WHEN sort_by = 'newest' THEN published_at END DESC NULLS LAST,
             CASE WHEN sort_by = 'helpful' THEN total END DESC NULLS LAST,
             score DESC, published_at DESC, id
    LIMIT (SELECT page_size FROM policy)
    OFFSET ((greatest(page_number, 1)::bigint - 1) * (SELECT page_size FROM policy));
$$;

REVOKE ALL ON FUNCTION app_private.search_resources(text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,integer)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.search_resources(text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,integer) TO nustverse_api;

COMMIT;
