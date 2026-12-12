-- Custom role permissions feed app_private.has_role and app_private.has_permission. Synthetic data, rolled back.
BEGIN;
DO $$
DECLARE
    curator uuid := gen_random_uuid();
    reviewer uuid := gen_random_uuid();
    viewer uuid := gen_random_uuid();
    admin uuid := gen_random_uuid();
    student uuid := gen_random_uuid();
    request uuid;
    support uuid;
    campus uuid := gen_random_uuid();
    school uuid := gen_random_uuid();
    programme uuid := gen_random_uuid();
    course uuid := gen_random_uuid();
BEGIN
    INSERT INTO public.campuses(id,code,name,city) VALUES(campus,'CROLE','Synthetic campus','Test');
    INSERT INTO public.schools(id,campus_id,abbreviation,name) VALUES(school,campus,'CROLE','Synthetic school');
    INSERT INTO public.programmes(id,school_id,name,duration_years) VALUES(programme,school,'Synthetic programme',4);
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
        (curator,'curator@roles.test',now()), (reviewer,'reviewer@roles.test',now()), (viewer,'viewer@roles.test',now()),
        (admin,'admin@roles.test',now()), (student,'student@roles.test',now());
    INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES
        (curator,'Curator',programme,2026), (reviewer,'Reviewer',programme,2026), (viewer,'Viewer',programme,2026),
        (admin,'Admin',programme,2026), (student,'Student',programme,2026);
    INSERT INTO public.user_roles(user_id,role_code) VALUES(admin,'administrator');

    ASSERT (SELECT count(*) FROM public.roles WHERE is_system) = 3;
    ASSERT EXISTS (SELECT 1 FROM public.role_permissions WHERE role_code='administrator' AND module='settings' AND can_remove);

    SET LOCAL ROLE nustverse_api;
    INSERT INTO public.roles(code,name,description) VALUES
        ('catalogue-curator','Catalogue curator',''), ('review-helper','Review helper',''), ('empty-role','Empty role','');
    INSERT INTO public.role_permissions(role_code,module,can_view,can_edit,can_remove) VALUES
        ('catalogue-curator','catalogue',true,true,false),
        ('review-helper','review',true,false,false),
        ('empty-role','settings',false,false,false);
    INSERT INTO public.user_roles(user_id,role_code) VALUES
        (curator,'catalogue-curator'), (reviewer,'review-helper'), (viewer,'empty-role');

    -- A custom role never counts as administrator; module checks go through has_permission.
    ASSERT NOT app_private.has_role(curator,'administrator');
    ASSERT app_private.has_permission(curator,'catalogue','view') AND app_private.has_permission(curator,'catalogue','edit');
    ASSERT NOT app_private.has_permission(curator,'catalogue','remove');
    ASSERT NOT app_private.has_permission(curator,'users','view') AND NOT app_private.has_permission(curator,'settings','edit');
    ASSERT app_private.has_permission(admin,'settings','remove') AND app_private.has_permission(admin,'users','edit');
    ASSERT app_private.has_permission(student,'upload','edit') AND NOT app_private.has_permission(student,'catalogue','view');
    ASSERT NOT app_private.has_permission(viewer,'settings','view') AND NOT app_private.has_permission(admin,'settings','delete');
    ASSERT app_private.has_permission(admin,NULL,'view') IS FALSE AND app_private.has_permission(admin,'users',NULL) IS FALSE;
    ASSERT NOT app_private.has_role(curator,'moderator');
    ASSERT app_private.has_role(reviewer,'moderator');
    ASSERT NOT app_private.has_role(reviewer,'administrator');
    ASSERT NOT app_private.has_role(viewer,'administrator') AND NOT app_private.has_role(viewer,'moderator');
    ASSERT app_private.has_role(curator,'catalogue-curator') AND app_private.has_role(curator,'student');

    -- A custom review role can hold moderator scopes and then moderates like a moderator.
    INSERT INTO public.courses(id,school_id,code,title) VALUES(course,school,'CR101','Synthetic course');
    INSERT INTO public.programme_courses(programme_id,course_id) VALUES(programme,course);
    INSERT INTO public.moderator_scopes(user_id,role_code,programme_id,admission_year,assigned_by)
        VALUES(reviewer,'review-helper',programme,2026,curator);
    ASSERT app_private.can_moderate_course(reviewer,course);
    BEGIN
        INSERT INTO public.moderator_scopes(user_id,role_code,programme_id,admission_year,assigned_by)
            VALUES(curator,'catalogue-curator',programme,2026,curator);
        RAISE EXCEPTION 'Expected review role check';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO public.moderator_scopes(user_id,role_code,programme_id,admission_year,assigned_by)
            VALUES(viewer,'review-helper',programme,2026,curator);
        RAISE EXCEPTION 'Expected holding role foreign key';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    ASSERT (SELECT can_edit AND can_remove FROM public.role_permissions WHERE role_code='student' AND module='browse');

    -- Catalogue editor: final catalogue request approval passes; settings and user requests are refused.
    INSERT INTO public.catalogue_requests(requester_id,programme_id,kind,proposed_name,status)
        VALUES(student,programme,'course','Synthetic course','pending_admin') RETURNING id INTO request;
    PERFORM app_private.review_catalogue_request(curator,request,'approved',NULL,course);
    ASSERT (SELECT status='approved' AND resolved_course_id=course AND reviewed_by=curator FROM public.catalogue_requests WHERE id=request);
    INSERT INTO public.support_requests(user_id,category,reason) VALUES(student,'other','Synthetic request') RETURNING id INTO support;
    BEGIN
        PERFORM app_private.patch_app_setting(curator,'uploads.enabled','false'::jsonb,'Test');
        RAISE EXCEPTION 'Expected settings permission check';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM app_private.review_support_request(curator,support,true,'Test');
        RAISE EXCEPTION 'Expected users permission check';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- A plain student passes none of the three.
    INSERT INTO public.catalogue_requests(requester_id,programme_id,kind,proposed_name,status)
        VALUES(student,programme,'course','Second course','pending_admin') RETURNING id INTO request;
    BEGIN
        PERFORM app_private.review_catalogue_request(student,request,'approved',NULL,course);
        RAISE EXCEPTION 'Expected catalogue permission check';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM app_private.patch_app_setting(student,'uploads.enabled','false'::jsonb,'Test');
        RAISE EXCEPTION 'Expected settings permission check';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM app_private.review_support_request(student,support,true,'Test');
        RAISE EXCEPTION 'Expected users permission check';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- The built-in administrator still passes all three.
    PERFORM app_private.review_catalogue_request(admin,request,'rejected','Duplicate',NULL);
    PERFORM app_private.patch_app_setting(admin,'uploads.enabled','false'::jsonb,'Test');
    ASSERT (SELECT value='false'::jsonb FROM public.app_settings WHERE key='uploads.enabled');
    PERFORM app_private.review_support_request(admin,support,false,'Test');
    ASSERT (SELECT status='rejected' AND reviewed_by=admin FROM public.support_requests WHERE id=support);

    -- Suspension still removes every derived role and permission.
    RESET ROLE;
    UPDATE public.profiles SET suspended_at=now(), suspension_reason='Test' WHERE id=curator;
    ASSERT NOT app_private.has_permission(curator,'catalogue','edit');

    -- Invalid codes and modules are rejected; a role in use cannot be deleted.
    BEGIN
        INSERT INTO public.roles(code,name,description) VALUES('Bad Code','Bad','');
        RAISE EXCEPTION 'Expected code format check';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO public.role_permissions(role_code,module) VALUES('review-helper','billing');
        RAISE EXCEPTION 'Expected module check';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        DELETE FROM public.roles WHERE code='review-helper';
        RAISE EXCEPTION 'Expected restrict while assigned';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    DELETE FROM public.user_roles WHERE user_id=reviewer AND role_code='review-helper';
    ASSERT NOT EXISTS (SELECT 1 FROM public.moderator_scopes WHERE user_id=reviewer);
    DELETE FROM public.user_roles WHERE role_code='empty-role';
    DELETE FROM public.roles WHERE code='empty-role';
    ASSERT NOT EXISTS (SELECT 1 FROM public.role_permissions WHERE role_code='empty-role');
END $$;
ROLLBACK;
