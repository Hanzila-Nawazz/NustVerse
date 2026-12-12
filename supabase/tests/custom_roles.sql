-- Custom role permissions feed app_private.has_role. Synthetic data, rolled back.
BEGIN;
DO $$
DECLARE
    curator uuid := gen_random_uuid();
    reviewer uuid := gen_random_uuid();
    viewer uuid := gen_random_uuid();
    campus uuid := gen_random_uuid();
    school uuid := gen_random_uuid();
    programme uuid := gen_random_uuid();
BEGIN
    INSERT INTO public.campuses(id,code,name,city) VALUES(campus,'CROLE','Synthetic campus','Test');
    INSERT INTO public.schools(id,campus_id,abbreviation,name) VALUES(school,campus,'CROLE','Synthetic school');
    INSERT INTO public.programmes(id,school_id,name,duration_years) VALUES(programme,school,'Synthetic programme',4);
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
        (curator,'curator@roles.test',now()), (reviewer,'reviewer@roles.test',now()), (viewer,'viewer@roles.test',now());
    INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES
        (curator,'Curator',programme,2026), (reviewer,'Reviewer',programme,2026), (viewer,'Viewer',programme,2026);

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

    ASSERT app_private.has_role(curator,'administrator');
    ASSERT NOT app_private.has_role(curator,'moderator');
    ASSERT app_private.has_role(reviewer,'moderator');
    ASSERT NOT app_private.has_role(reviewer,'administrator');
    ASSERT NOT app_private.has_role(viewer,'administrator') AND NOT app_private.has_role(viewer,'moderator');
    ASSERT app_private.has_role(curator,'catalogue-curator') AND app_private.has_role(curator,'student');

    -- Suspension still removes every derived role.
    RESET ROLE;
    UPDATE public.profiles SET suspended_at=now(), suspension_reason='Test' WHERE id=curator;
    ASSERT NOT app_private.has_role(curator,'administrator');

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
    DELETE FROM public.user_roles WHERE role_code='empty-role';
    DELETE FROM public.roles WHERE code='empty-role';
    ASSERT NOT EXISTS (SELECT 1 FROM public.role_permissions WHERE role_code='empty-role');
END $$;
ROLLBACK;
