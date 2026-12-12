-- Browse offerings are illustrative. Instructor names in catalogue.sql are fictional.
-- Unknown instructors use the schema's NULL value for these seeded offerings.
begin;

insert into public.course_offerings (course_id, term_id, instructor_id)
select c.id, t.id, null
from (values
    ('H12', 'ASAB', 'HU-101'),
    ('H12', 'ASAB', 'HU-107'),
    ('H12', 'ASAB', 'HU-110'),
    ('RI-CAE', 'CAE', 'HU-103'),
    ('RI-CAE', 'CAE', 'MATH-109'),
    ('RI-CAE', 'CAE', 'PHY-124'),
    ('RWP-CEME', 'CEME', 'EE-313'),
    ('RWP-CEME', 'CEME', 'HU-101'),
    ('RWP-CEME', 'CEME', 'MATH-101'),
    ('RWP-CEME', 'CEME', 'ME-113'),
    ('RWP-CEME', 'CEME', 'ME-212'),
    ('H12', 'IESE', 'ENE-101'),
    ('H12', 'IESE', 'HU-114'),
    ('H12', 'IESE', 'MATH-101'),
    ('H12', 'IGIS', 'GIE-100'),
    ('H12', 'IGIS', 'GIE-103'),
    ('H12', 'IGIS', 'GIE-104'),
    ('H12', 'JSPPL', 'GPA-101'),
    ('H12', 'JSPPL', 'HU-107'),
    ('H12', 'JSPPL', 'MCF-111'),
    ('RI-MCE', 'MCE', 'HU-101'),
    ('RI-MCE', 'MCE', 'MATH-121'),
    ('RI-MCE', 'MCE', 'ME-109'),
    ('RWP-MCS', 'MCS', 'CS-117'),
    ('RWP-MCS', 'MCS', 'HU-114'),
    ('RWP-MCS', 'MCS', 'PHY-102'),
    ('QTA-NBC', 'NBC', 'HU-101'),
    ('QTA-NBC', 'NBC', 'HU-114'),
    ('QTA-NBC', 'NBC', 'QR-100'),
    ('H12', 'NBS', 'ACC-101'),
    ('H12', 'NBS', 'CS-103'),
    ('H12', 'NBS', 'MATH-114'),
    ('H12', 'NBS', 'MGT-101'),
    ('H12', 'NBS', 'MGT-163'),
    ('H12', 'NICE', 'CE-112'),
    ('H12', 'NICE', 'CE-115'),
    ('H12', 'NICE', 'ME-107'),
    ('RI-MCE', 'NIT', 'CE-860'),
    ('RI-MCE', 'NIT', 'CE-862'),
    ('RI-MCE', 'NIT', 'CE-863'),
    ('H12', 'NLS', 'LLB-111'),
    ('H12', 'NLS', 'LLB-112'),
    ('H12', 'NLS', 'MATHS-109'),
    ('H12', 'NSHS', 'NO-CODE-BLOOD-IMMUNOLOGY-I'),
    ('H12', 'NSHS', 'NO-CODE-FOUNDATION-I'),
    ('H12', 'NSHS', 'NO-CODE-MUSCULOSKELETAL-MSK-I'),
    ('KHI-PNEC', 'PNEC', 'CS-114'),
    ('KHI-PNEC', 'PNEC', 'MATH-351'),
    ('KHI-PNEC', 'PNEC', 'ME-130'),
    ('KHI-PNEC', 'PNEC', 'ME-230'),
    ('H12', 'RIMMS', 'EE-841'),
    ('H12', 'RIMMS', 'EE-843'),
    ('H12', 'RIMMS', 'EE-844'),
    ('H12', 'S3H', 'ECO-101'),
    ('H12', 'S3H', 'ECO-103'),
    ('H12', 'S3H', 'ECO-111'),
    ('H12', 'S3H', 'STAT-103'),
    ('H12', 'SADA', 'ARCH-101'),
    ('H12', 'SADA', 'ARCH-151'),
    ('H12', 'SADA', 'ARCH-152'),
    ('H12', 'SADA', 'MATH-141'),
    ('H12', 'SCEE', 'CE-115'),
    ('H12', 'SCEE', 'CE-211'),
    ('H12', 'SCEE', 'CE-212'),
    ('H12', 'SCEE', 'CE-217'),
    ('H12', 'SCEE', 'HU-114'),
    ('H12', 'SCEE', 'QR-100'),
    ('H12', 'SCME', 'CHE-101'),
    ('H12', 'SCME', 'CHE-221'),
    ('H12', 'SCME', 'CHE-242'),
    ('H12', 'SEECS', 'CS-114'),
    ('H12', 'SEECS', 'CS-220'),
    ('H12', 'SEECS', 'CS-250'),
    ('H12', 'SEECS', 'HU-100'),
    ('H12', 'SEECS', 'HU-107-PAKISTAN-STUDIES'),
    ('H12', 'SEECS', 'SE-315'),
    ('H12', 'SINES', 'NO-CODE-FOUNDATIONAL-BIOLOGY'),
    ('H12', 'SINES', 'NO-CODE-PROGRAMMING'),
    ('H12', 'SINES', 'NO-CODE-STATISTICS'),
    ('H12', 'SMME', 'HU-114'),
    ('H12', 'SMME', 'MATH-101'),
    ('H12', 'SMME', 'ME-113'),
    ('H12', 'SMME', 'ME-122'),
    ('H12', 'SMME', 'ME-130'),
    ('H12', 'SNS', 'MATH-121'),
    ('H12', 'SNS', 'MATH-242'),
    ('H12', 'SNS', 'MATH-342'),
    ('H12', 'SNS', 'MATH-480'),
    ('H12', 'USPCAS-E', 'HU-101'),
    ('H12', 'USPCAS-E', 'HU-131'),
    ('H12', 'USPCAS-E', 'PHY-102')
) as d(campus_code, school_abbreviation, code)
join public.campuses cp on cp.code = d.campus_code
join public.schools s on s.campus_id = cp.id and s.abbreviation = d.school_abbreviation
join public.courses c on c.school_id = s.id
    and c.normalized_code = upper(regexp_replace(d.code, '[[:space:]-]+', '', 'g'))
cross join public.terms t
where t.year = 2026 and t.season in ('Spring', 'Fall')
on conflict do nothing;

insert into public.resource_types (name, description) values
    ('Practice Questions', 'Original questions with worked answers.'),
    ('Summary', 'A concise review of a topic or technique.')
on conflict do nothing;

commit;
