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

- The eight campus rows cover the university's five cities. The institutional roster combines the directory and the 2026 handbook, including SCEE's NICE, IESE and IGIS units and the H-12 research institute RIMMS. NIPCONS has its own Rawalpindi campus on Tamizuddin Road. BMAS teaching at affiliated sites is recorded under NIPCONS. [Institutions](https://nust.edu.pk/INSTITUTIONS/), [2025 prospectus](https://nust.edu.pk/wp-content/uploads/2020/03/MARCOMS-PROSPECTUS-2025-V.5.0-04032025_compressed.pdf), [2026 handbook](https://nust.edu.pk/wp-content/uploads/2020/03/UG-Student-Handbook-2026-28.10.2026.pdf), [NIPCONS campus](https://nipcons.nust.edu.pk/about-us/)
- The programme list combines the academic and admissions directories. It tracks the admissions-listed Robotics and Artificial Intelligence degrees and CIPS International Relations as inactive future entries. The CIPS launch is approved for Fall 2027. The Law School's current LLB is four years. [Academic directory](https://nust.edu.pk/academics/undergraduate/), [Admissions list](https://nust.edu.pk/admissions/undergraduates/list-of-ug-programmes-and-institutions/), [February 2026 decisions](https://nust.edu.pk/wp-content/uploads/2022/01/Minutes-of-73rd-ACM-for-uploading-of-Website-26-Mar-2026.pdf), [August 2026 decisions](https://nust.edu.pk/wp-content/uploads/2022/01/Agenda-Points-74th-ACM-24-August-2026-Decision.pdf), [LLB duration](https://nls.nust.edu.pk/announcement/)
- Course rows carry their source in the SQL. Reachable programme curricula take precedence. NUST study plans, handbooks, schedules and prospectuses supply older or partial coverage where current pages were unreachable. `NO-CODE-` marks published courses or modules without a published identifier. When a published code is already used for a different title at the same school, a title suffix distinguishes the new row and an alias retains the published code.
- The public programme pages for ASAB Agriculture and Food Science and Technology, PNEC Computer Science, and SEECS Artificial Intelligence timed out. The BMAS page loaded with an empty curriculum section. These five active programmes have no verified course links. NBC's Computer Science study plan identifies CS-110 as a shared prerequisite for Artificial Intelligence, which is the only course verified for that NBC programme. Other linked programmes also use partial or older sources where recorded in the SQL. [Programme directory](https://nust.edu.pk/academics/undergraduate/), [BMAS programme](https://nipcons.nust.edu.pk/program/bachelor-of-military-art-and-science-bmas-), [NBC study plan](https://nbc.nust.edu.pk/department-page/cs-tentative-study-plan/)
- All 27 institutions have at least three distinct illustrative course offerings in each of Spring and Fall 2026. CIPS, NIT and RIMMS use published postgraduate courses for browse. NIPCONS uses published short courses from its peace operations department. [CIPS scheme of studies](https://nust.edu.pk/wp-content/uploads/2020/03/Prospectus-Business-Social-Science-Architecture-2021-V.9.2-13102021.pdf#page=107), [NIPCONS courses](https://nipcons.nust.edu.pk/departments/department-of-electrical-engineering/)
- The owner-verified domains use exact matching. The central and student domains allow any catalogue school. NICE and IGIS domains lock to SCEE, the school holding their undergraduate programmes. [NUST institutional affiliations](https://nio.nust.edu.pk/mobility/focal-persons-for-internationalisation/)

## Publish the included PDFs

Use Node 20 or newer and get two access tokens through local `POST /api/v1/auth/login`. Pass the student and moderator tokens through the environment.

```sh
export UPLOADER_ACCESS_TOKEN MODERATOR_ACCESS_TOKEN
node database/seed/load-demo-documents.mjs http://127.0.0.1:8000/api/v1
```

The uploader needs enough daily quota for the selected files. The moderator needs a programme scope covering each selected course. Append manifest filenames to load a smaller batch. The loader uploads each PDF through its signed URL, waits for the URL to expire so the API can finalize the file, and submits it for both checks. It approves clean resources as the moderator and verifies the published file hash and search result. Rerunning with the same uploader reuses matching submissions and recovers unfinished drafts after their upload URLs expire.
