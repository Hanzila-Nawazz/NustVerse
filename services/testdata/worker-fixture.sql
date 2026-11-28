-- Synthetic local test catalogue only. PostgreSQL owner access is for disposable fixtures.
DO $$
DECLARE campus uuid; school uuid; programme uuid; course uuid; offering uuid; kind uuid;
        uploader uuid := gen_random_uuid(); moderator uuid := gen_random_uuid();
        suffix text := upper(left(replace(gen_random_uuid()::text, '-', ''), 8));
BEGIN
 INSERT INTO public.campuses(code,name,city) VALUES ('W'||suffix,'Synthetic campus','Test') RETURNING id INTO campus;
 INSERT INTO public.schools(campus_id,name,abbreviation) VALUES(campus,'Synthetic school',suffix) RETURNING id INTO school;
 INSERT INTO public.programmes(school_id,name,duration_years) VALUES(school,'Synthetic programme',4) RETURNING id INTO programme;
 INSERT INTO public.courses(school_id,code,title) VALUES(school,'CS-'||suffix,'Synthetic course') RETURNING id INTO course;
 INSERT INTO public.programme_courses(programme_id,course_id) VALUES(programme,course);
 INSERT INTO public.course_offerings(course_id) VALUES(course) RETURNING id INTO offering;
 INSERT INTO public.resource_types(name) VALUES('Synthetic type '||suffix) RETURNING id INTO kind;
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(uploader,uploader||'@example.test',now()),(moderator,moderator||'@example.test',now());
 INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES(uploader,'Synthetic student',programme,2025),(moderator,'Synthetic moderator',programme,2025);
 INSERT INTO public.user_roles(user_id,role_code) VALUES(moderator,'moderator'),(moderator,'administrator');
 INSERT INTO public.moderator_scopes(user_id,programme_id,admission_year,assigned_by) VALUES(moderator,programme,2025,moderator),(moderator,programme,2024,moderator);
 INSERT INTO public.course_follows(user_id,course_id) VALUES(moderator,course);
 CREATE TEMP TABLE worker_fixture AS SELECT uploader,moderator,offering,kind,course,programme;
END $$;
SELECT uploader,moderator,offering,kind,course,programme FROM worker_fixture;
