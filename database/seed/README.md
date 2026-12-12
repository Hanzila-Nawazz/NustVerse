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
- The programme list combines the academic and admissions directories. The admissions-listed Robotics and Artificial Intelligence degrees and CIPS International Relations are inactive until their announced Fall 2027 launch. The Law School's current LLB is four years. [Academic directory](https://nust.edu.pk/academics/undergraduate/), [Admissions list](https://nust.edu.pk/admissions/undergraduates/list-of-ug-programmes-and-institutions/), [2027 admissions updates](https://nust.edu.pk/admissions/undergraduates/updates-on-ug-admissions/), [LLB duration](https://nls.nust.edu.pk/announcement/)
- Course rows carry their source in the SQL. The Fall 2025 onward programme curricula supply courses and named electives where available. The seed keeps existing catalogue links and includes older NUST study plans, handbooks, schedules and prospectuses where documented. `NO-CODE-` marks published courses or modules without a finished identifier. A title suffix distinguishes separate courses with a shared published code at the same school, and a course alias retains the published code.
- The Bachelor of Military Art and Science is listed under NIPCONS. Its public curriculum section is empty and the department's scheme gives duration and credits without naming courses. It is the only active programme without verified course links. [BMAS programme](https://nipcons.nust.edu.pk/program/bachelor-of-military-art-and-science-bmas-), [NIPCONS department scheme](https://nipcons.nust.edu.pk/departments/department-of-humanities-sciences-2/)
- All 27 institutions have at least three distinct illustrative course offerings in each of Spring and Fall 2026. CIPS, NIT and RIMMS use published postgraduate courses for browse. NIPCONS uses published short courses from its peace operations department. [CIPS scheme of studies](https://nust.edu.pk/wp-content/uploads/2020/03/Prospectus-Business-Social-Science-Architecture-2021-V.9.2-13102021.pdf#page=107), [NIPCONS courses](https://nipcons.nust.edu.pk/departments/department-of-electrical-engineering/)
- The owner-verified domains use exact matching. The central and student domains allow any catalogue school. NICE and IGIS domains lock to SCEE, the school holding their undergraduate programmes. [NUST institutional affiliations](https://nio.nust.edu.pk/mobility/focal-persons-for-internationalisation/)

## Publish the included PDFs

Use Node 20 or newer and get two access tokens through local `POST /api/v1/auth/login`. Pass the student and moderator tokens through the environment.

```sh
export UPLOADER_ACCESS_TOKEN MODERATOR_ACCESS_TOKEN
node database/seed/load-demo-documents.mjs http://127.0.0.1:8000/api/v1
```

The uploader needs enough daily quota for the selected files. The moderator needs a programme scope covering each selected course. Append manifest filenames to load a smaller batch. The loader uploads each PDF through its signed URL, waits for the URL to expire so the API can finalize the file, and submits it for both checks. It approves clean resources as the moderator and verifies the published file hash and search result. Rerunning with the same uploader reuses matching submissions and recovers unfinished drafts after their upload URLs expire.
