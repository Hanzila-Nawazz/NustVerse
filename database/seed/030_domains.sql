-- Exact domain list verified by the project owner. A school mapping enforces profile selection.
begin;

with verified(domain, campus_code, school_abbreviation) as (
    values
        ('nust.edu.pk', null, null),
        ('student.nust.edu.pk', null, null),
        ('seecs.nust.edu.pk', 'H12', 'SEECS'),
        ('smme.nust.edu.pk', 'H12', 'SMME'),
        ('nbs.nust.edu.pk', 'H12', 'NBS'),
        ('mcs.nust.edu.pk', 'RWP-MCS', 'MCS'),
        ('ceme.nust.edu.pk', 'RWP-CEME', 'CEME'),
        ('pnec.nust.edu.pk', 'KHI-PNEC', 'PNEC'),
        ('cae.nust.edu.pk', 'RI-CAE', 'CAE'),
        ('s3h.nust.edu.pk', 'H12', 'S3H'),
        ('scme.nust.edu.pk', 'H12', 'SCME'),
        ('sada.nust.edu.pk', 'H12', 'SADA'),
        ('nice.nust.edu.pk', 'H12', 'SCEE'),
        ('igis.nust.edu.pk', 'H12', 'SCEE'),
        ('asab.nust.edu.pk', 'H12', 'ASAB'),
        ('sns.nust.edu.pk', 'H12', 'SNS'),
        ('scee.nust.edu.pk', 'H12', 'SCEE'),
        ('seecs.edu.pk', 'H12', 'SEECS'),
        ('smme.edu.pk', 'H12', 'SMME'),
        ('mcs.edu.pk', 'RWP-MCS', 'MCS'),
        ('sns.edu.pk', 'H12', 'SNS'),
        ('ceme.edu.pk', 'RWP-CEME', 'CEME'),
        ('nice.edu.pk', 'H12', 'SCEE')
)
insert into public.allowed_email_domains as existing (domain, school_id, is_active)
select v.domain, s.id, true
from verified v
left join public.campuses c on c.code = v.campus_code
left join public.schools s on s.campus_id = c.id and s.abbreviation = v.school_abbreviation
where v.school_abbreviation is null or s.id is not null
on conflict (domain) do update
set school_id = excluded.school_id, is_active = excluded.is_active
where (existing.school_id, existing.is_active)
      is distinct from (excluded.school_id, excluded.is_active);

commit;
