-- Demo catalogue for NustVerse (idempotent). Instructor names are fictional.
begin;
insert into campuses(code,name,city) values ('H12','NUST H-12','Islamabad')
on conflict (code) do nothing;

with c as (select id from campuses where code='H12')
insert into schools(campus_id,name,abbreviation)
select c.id,v.n,v.a from c,(values
 ('School of Electrical Engineering and Computer Science','SEECS'),
 ('School of Mechanical and Manufacturing Engineering','SMME'),
 ('NUST Business School','NBS'),
 ('School of Natural Sciences','SNS'),
 ('School of Social Sciences and Humanities','S3H'),
 ('School of Chemical and Materials Engineering','SCME')) v(n,a)
on conflict (campus_id,abbreviation) do nothing;

insert into allowed_email_domains(domain,school_id,is_active)
values ('student.nust.edu.pk',null,true) on conflict (domain) do nothing;
insert into allowed_email_domains(domain,school_id,is_active)
select 'seecs.edu.pk',s.id,true from schools s join campuses c on c.id=s.campus_id
where s.abbreviation='SEECS' and c.code='H12' on conflict (domain) do nothing;

insert into programmes(school_id,name,duration_years)
select s.id,v.n,4 from (values
 ('SEECS','BE Software Engineering'),('SEECS','BS Computer Science'),('SEECS','BE Electrical Engineering'),('SEECS','BS Data Science'),
 ('SMME','BE Mechanical Engineering'),('NBS','BBA'),('SNS','BS Mathematics'),('SCME','BE Chemical Engineering')) v(a,n)
join schools s on s.abbreviation=v.a
join campuses cp on cp.id=s.campus_id and cp.code='H12'
where not exists (select 1 from programmes p where p.school_id=s.id and lower(p.name)=lower(v.n));

insert into courses(school_id,code,title)
select s.id,v.code,v.title from (values
 ('SEECS','CS-110','Fundamentals of Computer Programming'),('SEECS','CS-118','Discrete Mathematics'),
 ('SEECS','CS-212','Object Oriented Programming'),('SEECS','CS-220','Database Systems'),
 ('SEECS','CS-250','Data Structures and Algorithms'),('SEECS','CS-330','Operating Systems'),
 ('SEECS','CS-342','Computer Networks'),('SEECS','CS-370','Artificial Intelligence'),
 ('SEECS','SE-210','Software Requirements Engineering'),('SEECS','SE-314','Software Construction'),
 ('SEECS','SE-315','Cloud Computing'),('SEECS','EE-221','Digital Logic Design'),
 ('SEECS','MATH-161','Calculus and Analytical Geometry'),('SEECS','MATH-222','Linear Algebra'),
 ('SEECS','HU-107','Technical and Business Writing'),
 ('SMME','ME-111','Engineering Drawing'),('SMME','ME-211','Thermodynamics'),
 ('NBS','ACC-101','Financial Accounting'),('NBS','MGT-101','Principles of Management'),
 ('SNS','MATH-121','Probability and Statistics')) v(a,code,title)
join schools s on s.abbreviation=v.a
join campuses cp on cp.id=s.campus_id and cp.code='H12'
on conflict (school_id,normalized_code) do nothing;

insert into programme_courses(programme_id,course_id)
select p.id,c.id from programmes p join schools s on s.id=p.school_id and s.abbreviation='SEECS'
join campuses cp on cp.id=s.campus_id and cp.code='H12'
join courses c on c.school_id=s.id and c.normalized_code in (
 'CS110','CS118','CS212','CS220','CS250','CS330','CS342','CS370',
 'SE210','SE314','SE315','EE221','MATH161','MATH222','HU107'
)
where (p.name in ('BE Software Engineering','BS Computer Science','BS Data Science') and c.normalized_code <> 'EE221')
   or (p.name='BE Electrical Engineering' and c.normalized_code in ('CS110','EE221','MATH161','MATH222','HU107','CS342'))
on conflict do nothing;

insert into course_aliases(course_id,alias)
select c.id,v.alias from (values ('CS-250','DSA'),('CS-212','OOP'),('CS-220','DBS'),('CS-330','OS'),('SE-315','Cloud'),('CS-110','FoCP'),('EE-221','DLD')) v(code,alias)
join courses c on c.normalized_code=replace(v.code,'-','')
join schools s on s.id=c.school_id and s.abbreviation='SEECS'
join campuses cp on cp.id=s.campus_id and cp.code='H12'
on conflict do nothing;

insert into instructors(name)
select v.n from (values ('Dr. Ayesha Siddiqui'),('Dr. Bilal Ahmed'),('Ms. Hira Qureshi'),('Dr. Kamran Malik'),('Mr. Usman Tariq'),('Dr. Sana Javed'),('Dr. Faisal Rehman'),('Ms. Maryam Iqbal')) v(n)
where not exists (select 1 from instructors i where i.name=v.n);
insert into instructor_schools(instructor_id,school_id)
select i.id,s.id from instructors i
cross join schools s
join campuses cp on cp.id=s.campus_id and cp.code='H12'
where s.abbreviation='SEECS' and i.name in (
 'Dr. Ayesha Siddiqui','Dr. Bilal Ahmed','Ms. Hira Qureshi','Dr. Kamran Malik',
 'Mr. Usman Tariq','Dr. Sana Javed','Dr. Faisal Rehman','Ms. Maryam Iqbal'
)
on conflict do nothing;

insert into terms(season,year) values ('Fall',2024),('Spring',2025),('Fall',2025),('Spring',2026),('Fall',2026) on conflict do nothing;

insert into course_offerings(course_id,term_id,instructor_id)
select c.id,t.id,i.id from (values
 ('CS-110','Fall',2024,'Ms. Hira Qureshi'),('CS-110','Fall',2025,'Ms. Hira Qureshi'),
 ('CS-118','Fall',2024,'Dr. Kamran Malik'),('CS-212','Spring',2025,'Mr. Usman Tariq'),
 ('CS-212','Spring',2026,'Mr. Usman Tariq'),('CS-220','Fall',2025,'Dr. Sana Javed'),
 ('CS-250','Fall',2025,'Dr. Bilal Ahmed'),('CS-250','Fall',2024,'Dr. Bilal Ahmed'),
 ('CS-330','Spring',2026,'Dr. Faisal Rehman'),('CS-342','Fall',2026,'Dr. Faisal Rehman'),
 ('CS-370','Fall',2026,'Dr. Ayesha Siddiqui'),('SE-210','Spring',2025,'Ms. Maryam Iqbal'),
 ('SE-314','Fall',2026,'Ms. Maryam Iqbal'),('SE-315','Fall',2026,'Dr. Ayesha Siddiqui'),
 ('EE-221','Spring',2025,'Dr. Kamran Malik'),('MATH-161','Fall',2024,'Dr. Sana Javed'),
 ('MATH-222','Spring',2025,'Dr. Sana Javed'),('HU-107','Fall',2025,'Ms. Hira Qureshi')) v(code,season,yr,inst)
join courses c on c.normalized_code=replace(v.code,'-','')
join schools s on s.id=c.school_id and s.abbreviation='SEECS'
join campuses cp on cp.id=s.campus_id and cp.code='H12'
join terms t on t.season=v.season and t.year=v.yr
join instructors i on i.name=v.inst
on conflict do nothing;

insert into resource_types(name,description) values
 ('Past Paper','Midterm, final or quiz papers from earlier terms.'),('Lecture Notes','Notes written for or during lectures.'),
 ('Slides','Lecture slide decks.'),('Lab Manual','Lab handouts and manuals.'),('Assignment','Assignment statements and solutions.'),
 ('Project Report','Course project reports and documentation.'),('Cheat Sheet','Short revision summaries.')
on conflict do nothing;

insert into tags(name) values ('midterm'),('final'),('quiz'),('solved'),('handwritten'),('lab'),('project'),('revision'),('cloud'),('algorithms')
on conflict do nothing;
commit;
select 'domains',count(*) from allowed_email_domains union all select 'schools',count(*) from schools union all select 'programmes',count(*) from programmes
union all select 'courses',count(*) from courses union all select 'instructors',count(*) from instructors union all select 'terms',count(*) from terms
union all select 'offerings',count(*) from course_offerings union all select 'types',count(*) from resource_types union all select 'tags',count(*) from tags;
