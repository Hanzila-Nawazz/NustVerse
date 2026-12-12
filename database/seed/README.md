# Local catalogue and demo seed

Run from the repository root after applying the Supabase migrations to the local Compose database.

```sh
set -e
for file in catalogue.sql 010_campuses_schools.sql 020_programmes_courses.sql 030_domains.sql 040_offerings.sql; do
  docker exec -i nustverse-app-postgres-1 psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 \
    < "database/seed/$file"
done
```

The first file preserves the original demo records and fictional instructors. The remaining files add campuses and institutions, undergraduate programmes and courses, verified domains, and browse offerings with unknown instructors for Spring and Fall 2026. The seed can be replayed in the same order.

## Sources and coverage

- The seven campuses follow the five-city campus list. The institutional roster combines the directory and the 2026 handbook, including SCEE's NICE, IESE and IGIS units and the H-12 research institute RIMMS. The Rawalpindi Cantonment row covers MCS and NIPCONS. BMAS teaching at affiliated sites is recorded under NIPCONS. [Institutions](https://nust.edu.pk/INSTITUTIONS/), [2025 prospectus](https://nust.edu.pk/wp-content/uploads/2020/03/MARCOMS-PROSPECTUS-2025-V.5.0-04032025_compressed.pdf), [2026 handbook](https://nust.edu.pk/wp-content/uploads/2020/03/UG-Student-Handbook-2026-28.10.2026.pdf), [BMAS programme](https://nipcons.nust.edu.pk/departments/department-of-humanities-sciences-2/)
- The programme list combines the academic and admissions directories. It tracks the admissions-listed Robotics and Artificial Intelligence degrees and CIPS International Relations as inactive future entries. The CIPS launch is approved for Fall 2027. The Law School's current LLB is four years. [Academic directory](https://nust.edu.pk/academics/undergraduate/), [Admissions list](https://nust.edu.pk/admissions/undergraduates/list-of-ug-programmes-and-institutions/), [February 2026 decisions](https://nust.edu.pk/wp-content/uploads/2022/01/Minutes-of-73rd-ACM-for-uploading-of-Website-26-Mar-2026.pdf), [August 2026 decisions](https://nust.edu.pk/wp-content/uploads/2022/01/Agenda-Points-74th-ACM-24-August-2026-Decision.pdf), [LLB duration](https://nls.nust.edu.pk/announcement/)
- Course rows carry their source in the SQL. Reachable programme curricula take precedence. NUST study plans, handbooks, schedules and prospectus extracts supply older or partial coverage where current pages were unreachable. `NO-CODE-` marks published modules or foundational subjects without a published identifier. When a published code is already used for a different title at the same school, a title suffix distinguishes the new row and an alias retains the published code. NIT and RIMMS have a small selection of sourced postgraduate courses for browse.
- Current course coverage is incomplete. The local catalogue has no course links for ASAB Agriculture and Food Science and Technology, NBC Artificial Intelligence and English, PNEC Computer Science and Maritime Sciences, S3H Liberal Arts and Humanities, SEECS Computer Engineering and Artificial Intelligence, and NIPCONS Military Art and Science. Some linked programmes have only partial or older source coverage. CIPS and NIPCONS have no browse offerings.
- The owner-verified domains use exact matching. The central and student domains allow any catalogue school. NICE and IGIS domains lock to SCEE, the school holding their undergraduate programmes. [NUST institutional affiliations](https://nio.nust.edu.pk/mobility/focal-persons-for-internationalisation/)

## Publish the included PDFs

Use Node 20 or newer and get two access tokens through local `POST /api/v1/auth/login`. Pass the student and moderator tokens through the environment.

```sh
export UPLOADER_ACCESS_TOKEN MODERATOR_ACCESS_TOKEN
node database/seed/load-demo-documents.mjs http://127.0.0.1:8000/api/v1
```

The uploader needs enough daily quota for the selected files. The moderator needs a programme scope covering each selected course. Append manifest filenames to load a smaller batch. The loader uploads each PDF through its signed URL, waits for the URL to expire so the API can finalize the file, and submits it for both checks. It approves clean resources as the moderator and verifies the published file hash and search result. Rerunning with the same uploader reuses matching submissions and recovers unfinished drafts after their upload URLs expire.
