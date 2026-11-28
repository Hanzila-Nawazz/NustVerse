-- Disposable integration fixture only. These grants are not approved runtime grants.
CREATE ROLE api_fixture LOGIN;
CREATE ROLE api_denied LOGIN;
GRANT USAGE ON SCHEMA public,app_private,auth TO api_fixture,api_denied;
GRANT SELECT(id,email,email_confirmed_at) ON auth.users TO api_fixture;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO api_fixture;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private TO api_fixture;
DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
    EXECUTE format('CREATE POLICY api_fixture_only ON public.%I TO api_fixture USING (true) WITH CHECK (true)',t);
  END LOOP;
END $$;
INSERT INTO public.campuses(id,code,name,city) VALUES('11111111-1111-4111-8111-111111111111','TEST','Synthetic campus','Test city');
INSERT INTO public.schools(id,campus_id,name,abbreviation) VALUES('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','Synthetic school','TEST');
INSERT INTO public.programmes(id,school_id,name,duration_years) VALUES('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','Synthetic programme',4);
INSERT INTO public.courses(id,school_id,code,title) VALUES('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','CS-101','Synthetic testing');
INSERT INTO public.programme_courses VALUES('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111',now());
INSERT INTO public.course_aliases(course_id,alias) VALUES('11111111-1111-4111-8111-111111111111','CS 101');
INSERT INTO public.instructors(id,name) VALUES('11111111-1111-4111-8111-111111111111','Synthetic instructor');
INSERT INTO public.instructor_schools(instructor_id,school_id) VALUES('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111');
INSERT INTO public.terms(id,season,year) VALUES('11111111-1111-4111-8111-111111111111','Fall',2026);
INSERT INTO public.course_offerings(id,course_id) VALUES('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111');
INSERT INTO public.resource_types(id,name) VALUES('11111111-1111-4111-8111-111111111111','Synthetic notes');
INSERT INTO public.tags(id,name) VALUES('11111111-1111-4111-8111-111111111111','Synthetic tag');
INSERT INTO public.allowed_email_domains(domain) VALUES('example.test');
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
('11111111-1111-4111-8111-111111111111','student@example.test',now()),
('22222222-2222-4222-8222-222222222222','moderator@example.test',now()),
('33333333-3333-4333-8333-333333333333','admin@example.test',now());
INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES
('22222222-2222-4222-8222-222222222222','Synthetic moderator','11111111-1111-4111-8111-111111111111',2026),
('33333333-3333-4333-8333-333333333333','Synthetic administrator','11111111-1111-4111-8111-111111111111',2026);
INSERT INTO public.user_roles(user_id,role_code) VALUES
('22222222-2222-4222-8222-222222222222','moderator'),
('33333333-3333-4333-8333-333333333333','administrator');
INSERT INTO public.moderator_scopes(user_id,programme_id,admission_year,assigned_by) VALUES
('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',2026,'33333333-3333-4333-8333-333333333333');
