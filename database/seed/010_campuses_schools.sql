-- Institutional names and locations are sourced in README.md.
begin;

insert into public.campuses (code, name, city, location) values
    ('H12', 'NUST H-12', 'Islamabad', 'Sector H-12'),
    ('RWP-MCS', 'NUST Rawalpindi Cantonment Campus', 'Rawalpindi', 'Rawalpindi Cantonment'),
    ('RWP-CEME', 'NUST College of Electrical and Mechanical Engineering Campus', 'Rawalpindi', 'Peshawar Road'),
    -- https://nipcons.nust.edu.pk/about-us/
    ('RWP-NIPCONS', 'NUST NIPCONS Rawalpindi Campus', 'Rawalpindi', 'Tamizuddin Road'),
    ('RI-CAE', 'NUST College of Aeronautical Engineering Campus', 'Risalpur', 'PAF Academy Asghar Khan'),
    ('RI-MCE', 'NUST Military College of Engineering Campus', 'Risalpur', 'Risalpur Cantonment'),
    ('KHI-PNEC', 'NUST Pakistan Navy Engineering College Campus', 'Karachi', 'Habib Ibrahim Rahimtoola Road'),
    ('QTA-NBC', 'NUST Balochistan Campus', 'Quetta', 'Chaghai Road, Quetta Cantonment')
on conflict (code) do nothing;

-- Earlier catalogue replays placed NIPCONS at the MCS site. Keep its school ID.
update public.schools s
set campus_id = destination.id
from public.campuses previous, public.campuses destination
where previous.code = 'RWP-MCS' and destination.code = 'RWP-NIPCONS'
    and s.campus_id = previous.id and s.abbreviation = 'NIPCONS'
    and not exists (
        select from public.schools current
        where current.campus_id = destination.id and current.abbreviation = s.abbreviation
    );

insert into public.schools (campus_id, abbreviation, name)
select c.id, s.abbreviation, s.name
from (values
    ('H12', 'SEECS', 'School of Electrical Engineering and Computer Science'),
    ('H12', 'SMME', 'School of Mechanical and Manufacturing Engineering'),
    ('H12', 'NBS', 'NUST Business School'),
    ('H12', 'SNS', 'School of Natural Sciences'),
    ('H12', 'S3H', 'School of Social Sciences and Humanities'),
    ('H12', 'SCME', 'School of Chemical and Materials Engineering'),
    ('H12', 'SCEE', 'School of Civil and Environmental Engineering'),
    ('H12', 'NICE', 'NUST Institute of Civil Engineering'),
    ('H12', 'IESE', 'Institute of Environmental Sciences and Engineering'),
    ('H12', 'IGIS', 'Institute of Geographical Information Systems'),
    ('H12', 'USPCAS-E', 'US-Pakistan Center for Advanced Studies in Energy'),
    ('H12', 'SADA', 'School of Art, Design and Architecture'),
    ('H12', 'CIPS', 'Centre for International Peace and Stability'),
    ('H12', 'NLS', 'NUST Law School'),
    ('H12', 'JSPPL', 'Jinnah School of Public Policy and Leadership'),
    ('H12', 'ASAB', 'Atta-Ur-Rahman School of Applied Biosciences'),
    ('H12', 'NSHS', 'NUST School of Health Sciences'),
    ('H12', 'SINES', 'School of Interdisciplinary Engineering and Sciences'),
    ('H12', 'RIMMS', 'Research Institute for Microwave and Millimeter-Wave Studies'),
    ('RWP-MCS', 'MCS', 'Military College of Signals'),
    ('RWP-NIPCONS', 'NIPCONS', 'NUST Institute of Peace and Conflict Studies'),
    ('RWP-CEME', 'CEME', 'College of Electrical and Mechanical Engineering'),
    ('RI-CAE', 'CAE', 'College of Aeronautical Engineering'),
    ('RI-MCE', 'MCE', 'Military College of Engineering'),
    ('RI-MCE', 'NIT', 'National Institute of Transportation'),
    ('KHI-PNEC', 'PNEC', 'Pakistan Navy Engineering College'),
    ('QTA-NBC', 'NBC', 'NUST Balochistan Campus')
) as s(campus_code, abbreviation, name)
join public.campuses c on c.code = s.campus_code
on conflict (campus_id, abbreviation) do nothing;

commit;
