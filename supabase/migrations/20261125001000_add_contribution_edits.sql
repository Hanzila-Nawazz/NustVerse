-- UPL7: owner edits metadata while checked content remains in its revision.
BEGIN;

CREATE FUNCTION app_private.edit_contribution(
    actor uuid, resource_uuid uuid, new_title text, new_description text, new_tags uuid[]
) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    contribution public.resources;
    selected_tags uuid[] := coalesce(new_tags, ARRAY[]::uuid[]);
BEGIN
    IF NOT app_private.is_active_student(actor) THEN
        RAISE EXCEPTION 'Verified complete profile required' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO contribution FROM public.resources WHERE id = resource_uuid FOR UPDATE;
    IF NOT FOUND OR contribution.uploader_id <> actor THEN
        RAISE EXCEPTION 'Contribution owner required' USING ERRCODE = '42501';
    END IF;
    IF contribution.status NOT IN ('draft', 'published', 'changes_requested', 'rejected', 'check_failed') THEN
        RAISE EXCEPTION 'Contribution cannot be edited in its current state';
    END IF;
    IF cardinality(selected_tags) > 5 OR cardinality(selected_tags) <> (
        SELECT count(*) FROM public.tags t WHERE t.id = ANY(selected_tags) AND t.is_active
    ) THEN
        RAISE EXCEPTION 'Choose up to five distinct, active tags' USING ERRCODE = '23514';
    END IF;
    UPDATE public.resources
    SET title = nullif(btrim(new_title), ''), description = new_description
    WHERE id = resource_uuid;

    DELETE FROM public.resource_tags WHERE resource_id = resource_uuid AND tag_id <> ALL(selected_tags);
    INSERT INTO public.resource_tags(resource_id, tag_id)
    SELECT resource_uuid, t.id FROM public.tags t
    WHERE t.id = ANY(selected_tags)
      AND NOT EXISTS (SELECT 1 FROM public.resource_tags rt
                      WHERE rt.resource_id = resource_uuid AND rt.tag_id = t.id);
END;
$$;

REVOKE ALL ON FUNCTION app_private.edit_contribution(uuid, uuid, text, text, uuid[])
FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
