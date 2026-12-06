-- Synthetic fixtures shared across SQL sessions in the disposable test database.
DO $$
DECLARE
    campus uuid;
    school uuid;
    programme uuid;
    course uuid;
    offering uuid;
    resource_type uuid;
    student uuid;
    resource uuid;
    revision uuid;
    item integer;
BEGIN
    INSERT INTO public.campuses(code,name,city) VALUES ('CONCURRENT','Synthetic campus','Test') RETURNING id INTO campus;
    INSERT INTO public.schools(campus_id,name,abbreviation) VALUES (campus,'Synthetic school','CON') RETURNING id INTO school;
    INSERT INTO public.programmes(school_id,name,duration_years) VALUES (school,'Synthetic programme',4) RETURNING id INTO programme;
    INSERT INTO public.courses(school_id,code,title) VALUES (school,'CS-101','Synthetic course') RETURNING id INTO course;
    INSERT INTO public.course_offerings(course_id) VALUES (course) RETURNING id INTO offering;
    INSERT INTO public.resource_types(name) VALUES ('Synthetic concurrency fixture') RETURNING id INTO resource_type;
    FOR item IN 1..3 LOOP
        student := ('10000000-0000-0000-0000-00000000000' || item)::uuid;
        INSERT INTO auth.users(id,email,email_confirmed_at) VALUES (student,student || '@example.test',now());
        INSERT INTO public.profiles(id,display_name,programme_id,admission_year)
        VALUES (student,'Synthetic student',programme,2025);
    END LOOP;
    FOR item IN 1..3 LOOP
        resource := ('20000000-0000-0000-0000-00000000000' || item)::uuid;
        INSERT INTO public.resources(id,uploader_id,offering_id,resource_type_id,title)
        VALUES (resource,'10000000-0000-0000-0000-000000000001',offering,resource_type,'Synthetic resource ' || item);
        INSERT INTO public.resource_revisions(resource_id,revision_number,content_kind,link_url,sharing_rights_confirmed_at)
        VALUES (resource,1,CASE WHEN item < 3 THEN 'files' ELSE 'link' END,
            CASE WHEN item = 3 THEN 'https://example.test/fixture' END,now()) RETURNING id INTO revision;
        UPDATE public.resources SET current_revision_id = revision WHERE id = resource;
        IF item < 3 THEN
            INSERT INTO public.resource_files(id,revision_id,slot,original_name,byte_size,
                storage_provider,storage_container,object_key,upload_completed_at)
            VALUES (('40000000-0000-0000-0000-00000000000' || item)::uuid, revision,1,'test.pdf',100,
                'synthetic','quarantine','file-' || item,now());
            IF item = 2 THEN
                UPDATE public.resources SET status = 'processing' WHERE id = resource;
            END IF;
        ELSE
            UPDATE public.resources SET status = 'processing' WHERE id = resource;
            UPDATE public.resource_revisions SET check_status = 'passed' WHERE id = revision;
            PERFORM app_private.queue_content_check(revision);
            PERFORM app_private.complete_content_check(
                (app_private.claim_content_check(NULL,revision)->>'id')::uuid,1,'local',0.1,NULL);
            UPDATE public.resources SET status = 'published' WHERE id = resource;
        END IF;
    END LOOP;
END;
$$;
