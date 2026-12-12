-- Synthetic provider records exercise the policy without an external OAuth provider.
BEGIN;
DO $$
DECLARE
    student uuid := gen_random_uuid();
    email_student uuid := gen_random_uuid();
    allowed_school uuid := gen_random_uuid();
    other_school uuid := gen_random_uuid();
    campus uuid := gen_random_uuid();
    allowed_programme uuid := gen_random_uuid();
    other_programme uuid := gen_random_uuid();
    claims jsonb := '{
        "email":"Student@azure-policy.test",
        "email_verified":true,
        "iss":"https://login.microsoftonline.com/1511ab2e-502b-4e2d-bd68-f679f549b5a2/v2.0",
        "custom_claims":{"tid":"1511ab2e-502b-4e2d-bd68-f679f549b5a2"}
    }';
BEGIN
    INSERT INTO public.campuses(id,code,name,city) VALUES(campus,'AZPOL','Synthetic campus','Test');
    INSERT INTO public.schools(id,campus_id,abbreviation,name) VALUES
        (allowed_school,campus,'AZPOLA','Synthetic A'), (other_school,campus,'AZPOLB','Synthetic B');
    INSERT INTO public.programmes(id,school_id,name,duration_years) VALUES
        (allowed_programme,allowed_school,'Synthetic A',4), (other_programme,other_school,'Synthetic B',4);
    INSERT INTO public.allowed_email_domains(domain,school_id) VALUES ('azure-policy.test',allowed_school);
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
        (student,'student@azure-policy.test',NULL), (email_student,'email@azure-policy.test',now());
    INSERT INTO auth.identities(provider_id,user_id,provider,identity_data,created_at)
        VALUES(student::text,student,'azure',claims,now());

    SET LOCAL ROLE nustverse_api;
    ASSERT (SELECT policy_error IS NULL AND verified_at IS NOT NULL FROM app_private.azure_account(student));
    ASSERT (SELECT email_confirmed_at IS NOT NULL FROM app_private.auth_user(student));
    ASSERT NOT EXISTS (SELECT 1 FROM app_private.azure_account(email_student));
    ASSERT (SELECT email_confirmed_at IS NOT NULL FROM app_private.auth_user(email_student));
    ASSERT NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=student);
    BEGIN
        INSERT INTO public.profiles(id,display_name,programme_id,admission_year)
            VALUES(student,'Microsoft student',other_programme,2026);
        RAISE EXCEPTION 'Expected school lock';
    EXCEPTION WHEN check_violation THEN
        ASSERT SQLERRM LIKE 'School is locked%';
    END;
    INSERT INTO public.profiles(id,display_name,programme_id,admission_year)
        VALUES(student,'Microsoft student',allowed_programme,2026);
    ASSERT app_private.is_active_student(student);
    ASSERT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=student AND role_code='student');
    INSERT INTO public.support_requests(user_id,category,requested_school_id,reason)
        VALUES(student,'school_change',other_school,'Synthetic school transfer');
    ASSERT NOT has_schema_privilege('nustverse_api','auth','USAGE');
    ASSERT NOT has_function_privilege('authenticated','app_private.azure_account(uuid)','EXECUTE');
    RESET ROLE;

    UPDATE auth.identities SET identity_data=claims #- '{custom_claims,tid}' WHERE user_id=student;
    ASSERT (SELECT policy_error='azure_tenant_not_allowed' AND verified_at IS NULL FROM app_private.azure_account(student));
    UPDATE auth.identities SET identity_data=jsonb_set(claims,'{custom_claims,tid}','"wrong-tenant"') WHERE user_id=student;
    ASSERT (SELECT policy_error='azure_tenant_not_allowed' FROM app_private.azure_account(student));
    UPDATE auth.identities SET identity_data=jsonb_set(claims,'{email_verified}','false') WHERE user_id=student;
    ASSERT (SELECT policy_error='email_not_verified' AND verified_at IS NULL FROM app_private.azure_account(student));
    UPDATE auth.identities SET identity_data=jsonb_set(claims,'{email}','"other@azure-policy.test"') WHERE user_id=student;
    ASSERT (SELECT policy_error='email_not_verified' AND verified_at IS NULL FROM app_private.azure_account(student));
    UPDATE auth.identities SET identity_data=jsonb_set(claims,'{email}','"student@sub.azure-policy.test"') WHERE user_id=student;
    ASSERT (SELECT policy_error='email_domain_not_allowed' FROM app_private.azure_account(student));
    UPDATE auth.identities SET identity_data=claims WHERE user_id=student;
    UPDATE public.allowed_email_domains SET is_active=false WHERE domain='azure-policy.test';
    ASSERT (SELECT policy_error='email_domain_not_allowed' FROM app_private.azure_account(student));
END;
$$;
ROLLBACK;
