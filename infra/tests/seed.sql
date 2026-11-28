-- Local synthetic catalogue only. Real accounts are created and confirmed through Auth.
BEGIN;
INSERT INTO public.campuses(id,code,name,city) VALUES ('eeeeeeee-1111-4111-8111-111111111111','LOCAL','Local test campus','Synthetic city') ON CONFLICT DO NOTHING;
INSERT INTO public.schools(id,campus_id,name,abbreviation) VALUES ('eeeeeeee-1111-4111-8111-111111111111','eeeeeeee-1111-4111-8111-111111111111','Local test school','LOCAL') ON CONFLICT DO NOTHING;
INSERT INTO public.programmes(id,school_id,name,duration_years) VALUES ('eeeeeeee-1111-4111-8111-111111111111','eeeeeeee-1111-4111-8111-111111111111','Local test programme',4) ON CONFLICT DO NOTHING;
INSERT INTO public.courses(id,school_id,code,title) VALUES ('eeeeeeee-1111-4111-8111-111111111111','eeeeeeee-1111-4111-8111-111111111111','LOCAL-101','Local infrastructure testing') ON CONFLICT DO NOTHING;
INSERT INTO public.programme_courses(programme_id,course_id) VALUES ('eeeeeeee-1111-4111-8111-111111111111','eeeeeeee-1111-4111-8111-111111111111') ON CONFLICT DO NOTHING;
INSERT INTO public.course_offerings(id,course_id) VALUES ('eeeeeeee-1111-4111-8111-111111111111','eeeeeeee-1111-4111-8111-111111111111') ON CONFLICT DO NOTHING;
INSERT INTO public.resource_types(id,name) VALUES ('eeeeeeee-1111-4111-8111-111111111111','Local test notes') ON CONFLICT DO NOTHING;
INSERT INTO public.allowed_email_domains(domain) VALUES ('example.test') ON CONFLICT DO NOTHING;
COMMIT;
