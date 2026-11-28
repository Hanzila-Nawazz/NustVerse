-- Synthetic, repeatable regression suite. Run after every migration; retain no data.
BEGIN;
CREATE FUNCTION pg_temp.expect_error(statement text, expected_code text, expected_constraint text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE caught_constraint text;
BEGIN
    BEGIN EXECUTE statement;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS caught_constraint = CONSTRAINT_NAME;
        IF SQLSTATE <> expected_code OR (expected_constraint IS NOT NULL AND caught_constraint <> expected_constraint) THEN RAISE; END IF;
        RETURN;
    END;
    RAISE EXCEPTION 'Expected failure: %',statement;
END;
$$;
DO $$
DECLARE campus uuid := gen_random_uuid(); school_a uuid := gen_random_uuid(); school_b uuid := gen_random_uuid();
    school_c uuid := gen_random_uuid(); prog_a uuid := gen_random_uuid(); prog_b uuid := gen_random_uuid();
    prog_c uuid := gen_random_uuid(); student uuid := gen_random_uuid(); admin uuid := gen_random_uuid();
    unlocked uuid := gen_random_uuid(); unverified uuid := gen_random_uuid(); req uuid; denied uuid;
BEGIN
    INSERT INTO public.campuses(id,code,name,city) VALUES(campus,'LOCKTEST','Synthetic lock campus','Test');
    INSERT INTO public.schools(id,campus_id,name,abbreviation) VALUES
        (school_a,campus,'Synthetic A','LOCKA'),(school_b,campus,'Synthetic B','LOCKB'),(school_c,campus,'Synthetic C','LOCKC');
    INSERT INTO public.programmes(id,school_id,name,duration_years) VALUES
        (prog_a,school_a,'Lock A',4),(prog_b,school_b,'Lock B',4),(prog_c,school_c,'Lock C',4);
    INSERT INTO public.allowed_email_domains(domain,school_id) VALUES('school-lock.test',school_a),('no-lock.test',NULL);
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
        (student,'student@SCHOOL-LOCK.TEST',now()),(admin,'admin@no-lock.test',now()),
        (unlocked,'student@no-lock.test',now()),(unverified,'unverified@school-lock.test',NULL);
    PERFORM pg_temp.expect_error(format('INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES(%L,%L,%L,2026)',student,'Mismatch',prog_b),'23514','profiles_email_domain_school_lock');
    INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES
        (student,'Locked student',prog_a,2026),(admin,'Administrator',prog_b,2026),
        (unlocked,'Unlocked student',prog_c,2026),(unverified,'Unverified',prog_b,2026);
    INSERT INTO public.user_roles(user_id,role_code) VALUES(admin,'administrator');
    PERFORM pg_temp.expect_error(format('UPDATE public.profiles SET programme_id=%L WHERE id=%L',prog_b,student),'23514','profiles_email_domain_school_lock');
    PERFORM pg_temp.expect_error(format('UPDATE public.programmes SET school_id=%L WHERE id=%L',school_b,prog_a),'23514','profiles_email_domain_school_lock');
    PERFORM pg_temp.expect_error(format('UPDATE public.allowed_email_domains SET school_id=%L WHERE domain=%L',school_b,'school-lock.test'),'23514','profiles_email_domain_school_lock');
    PERFORM pg_temp.expect_error(format('UPDATE auth.users SET email_confirmed_at=now() WHERE id=%L',unverified),'23514','profiles_email_domain_school_lock');
    INSERT INTO public.support_requests(user_id,category,requested_school_id,reason)
        VALUES(student,'school_change',school_b,'I transferred to the other school') RETURNING id INTO req;
    PERFORM pg_temp.expect_error(format('INSERT INTO public.support_requests(user_id,category,requested_school_id,reason) VALUES(%L,%L,%L,%L)',student,'school_change',school_c,'Duplicate pending'),'23505');
    PERFORM pg_temp.expect_error(format('UPDATE public.support_requests SET requested_school_id=%L WHERE id=%L',school_c,req),'23514');
    PERFORM pg_temp.expect_error(format('SELECT app_private.review_support_request(%L,%L,true,%L)',student,req,'Unauthorized'),'42501');
    PERFORM pg_temp.expect_error(format('SELECT app_private.review_support_request(%L,%L,true,%L)',admin,req,' '),'P0001');
    PERFORM app_private.review_support_request(admin,req,false,'No evidence yet');
    ASSERT NOT EXISTS(SELECT 1 FROM public.school_change_overrides WHERE request_id=req);
    PERFORM pg_temp.expect_error(format('UPDATE public.profiles SET programme_id=%L WHERE id=%L',prog_b,student),'23514','profiles_email_domain_school_lock');
    INSERT INTO public.support_requests(user_id,category,requested_school_id,reason)
        VALUES(student,'school_change',school_b,'Transfer documentation confirmed') RETURNING id INTO req;
    -- Validate helper and profile enforcement as the real restricted runtime role.
    EXECUTE 'SET LOCAL ROLE nustverse_api';
    PERFORM app_private.review_support_request(admin,req,true,'Registrar confirmed transfer');
    UPDATE public.profiles SET programme_id=prog_b WHERE id=student;
    PERFORM pg_temp.expect_error(format('INSERT INTO public.school_change_overrides(request_id,user_id,school_id,email_domain,approved_by,reason) VALUES(%L,%L,%L,%L,%L,%L)',req,student,school_c,'school-lock.test',admin,'Forged'),'42501');
    EXECUTE 'RESET ROLE';
    ASSERT EXISTS(SELECT 1 FROM public.school_change_overrides WHERE request_id=req AND school_id=school_b AND approved_by=admin);
    ASSERT EXISTS(SELECT 1 FROM public.audit_log WHERE entity_id=req AND actor_id=admin AND action='approved'
        AND reason='Registrar confirmed transfer' AND details->>'requested_school_id'=school_b::text);
    PERFORM pg_temp.expect_error(format('UPDATE public.school_change_overrides SET school_id=%L WHERE request_id=%L',school_c,req),'42501');
    PERFORM pg_temp.expect_error(format('DELETE FROM public.school_change_overrides WHERE request_id=%L',req),'42501');
    PERFORM pg_temp.expect_error(format('SELECT app_private.review_support_request(%L,%L,true,%L)',admin,req,'Repeated'),'P0001');
    PERFORM pg_temp.expect_error(format('UPDATE public.profiles SET programme_id=%L WHERE id=%L',prog_c,student),'23514','profiles_email_domain_school_lock');
    UPDATE public.profiles SET programme_id=prog_a WHERE id=student;
    -- Email changes cannot reuse an override from the old domain.
    INSERT INTO public.allowed_email_domains(domain,school_id) VALUES('new-school-lock.test',school_a);
    UPDATE auth.users SET email='student@new-school-lock.test' WHERE id=student;
    PERFORM pg_temp.expect_error(format('UPDATE public.profiles SET programme_id=%L WHERE id=%L',prog_b,student),'23514','profiles_email_domain_school_lock');
    INSERT INTO public.support_requests(user_id,category,requested_school_id,reason)
        VALUES(student,'school_change',school_c,'New request') RETURNING id INTO denied;
    UPDATE auth.users SET email='student@school-lock.test' WHERE id=student;
    PERFORM pg_temp.expect_error(format('SELECT app_private.review_support_request(%L,%L,true,%L)',admin,denied,'Stale domain'),'P0001');
    ASSERT (SELECT status='pending' FROM public.support_requests WHERE id=denied);
    ASSERT NOT EXISTS(SELECT 1 FROM public.school_change_overrides WHERE request_id=denied);
    PERFORM app_private.review_support_request(admin,denied,false,'Domain changed');
    UPDATE public.profiles SET programme_id=prog_b WHERE id=unlocked;
    ASSERT NOT has_table_privilege('anon','public.school_change_overrides','SELECT');
    ASSERT NOT has_table_privilege('nustverse_api','public.school_change_overrides','INSERT');
    ASSERT NOT has_function_privilege('authenticated','app_private.review_support_request(uuid,uuid,boolean,text)','EXECUTE');
END;
$$;
ROLLBACK;
SELECT 'Domain school lock SQL checks passed' AS result;
