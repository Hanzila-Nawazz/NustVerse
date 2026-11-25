# Academic catalogue

Approved implementation scope: the catalogue used to organise academic resources. Migration: `20261125000100_create_academic_catalogue.sql`. Resource uploads, profiles, moderation, and their authorization rules follow in later migrations.

## Tables and relationships

| Table | Purpose and main fields |
| --- | --- |
| campuses | Permanent UUID, unique uppercase code, name, city, optional location text |
| schools | Campus reference, name, abbreviation unique within that campus |
| programmes | School reference, name unique within that school, positive duration in years |
| courses | School reference, displayed code, generated normalized code, title |
| programme_courses | Unique programme/course pair; shared courses appear under multiple programmes |
| course_aliases | Search names linked to a course; unique ignoring case within that course |
| instructors | Permanent UUID, name, optional public description to distinguish namesakes |
| instructor_schools | Unique instructor/school pair; supports shared or visiting instructors |
| terms | Unique season/year pair, such as Fall 2026 |
| course_offerings | Unique course/term/instructor combination; no programme, batch, or section |
| allowed_email_domains | Unique lowercase exact domain, optional school association, active flag |
| resource_types | Unique name ignoring case, optional description, active flag |

Entity tables use generated UUID primary keys. Link tables use the pair of foreign keys as their primary key. Creation timestamps are timezone-aware. Referenced records cannot be deleted while links still use them. Active flags let admins retire catalogue entries without deleting history; enforcing which active records may be selected is future backend work.

The location field is an address or description, not coordinates. School associations on allowed domains are catalogue hints; they do not establish a student's identity, school, or permissions. No real student domains or catalogue data are seeded in this migration.

## How resource organisation works

A synthetic Basic Electronics course can be linked to both SE and EE programmes. An offering identifies that course taught in Fall 2026 by Instructor A. A different instructor or term creates another offering. Future resources reference the offering and one resource type; a resource type describes purpose, not file format.

Course codes are unique within a school after removing spaces/hyphens and converting to uppercase. `CS 330`, `CS-330`, and `cs330` therefore collide within one school, but may exist independently at different schools. Equal course names do not merge courses automatically. Programme/course and instructor/school links allow explicit cross-school associations without automatically creating or authorising them.

Unknown offering term/instructor is stored as NULL and displayed as "Not sure". PostgreSQL's `UNIQUE NULLS NOT DISTINCT` constraint prevents duplicate unknown offerings as well as fully specified duplicates. If correcting an unknown offering collides with an existing offering, the later moderation workflow must reuse that existing offering and reassign affected resources transactionally; do not create another duplicate.

Instructor names are not unique: two people can share a name. Admins maintain instructor-school links; no rule assumes that a teacher can only teach a course owned by one school.

## Requirements and approved refinements

- CAT1, CAT2, CAT3, CAT6: catalogue entities, shared courses, offering identity, aliases, and school-scoped course codes. CAT4 is enabled by these relationships; its UI/API is not implemented.
- CAT2 refinement approved by Hanzila: students browse programme courses freely; no recommended semester column or curriculum history.
- AUTH1: allowed domain records only. Signup enforcement is not implemented yet.
- PROF1-2: programme hierarchy and duration support future profiles/year tags.
- SRCH1-2: alias records and normalized codes only; full-text search comes later.
- ADM1 and UPL1: dynamic resource types. Deactivate used types; future resource foreign keys must restrict deletion.
- No taught-batch/programme links on offerings, as approved. Request workflow (CAT5) and resources/files have not been created.

## Access and testing

All 12 tables have RLS enabled and all table privileges revoked from PUBLIC, anon, authenticated, and service_role. There are no user-facing policies yet. This is a closed foundation, not completed application authorization; migrations run as the database owner. Agree the backend connection model and roles before granting access. Privileged credentials are not a substitute for per-user authorization.

Run `npm.cmd run db:test:catalogue` with Docker running. The test uses the already downloaded PostgreSQL 17.12 image, creates a disposable container with no network or published ports, applies this migration to a fresh database, runs synthetic SQL checks, and removes the container. It does not touch development volumes or use a Supabase account. The SQL tests roll back their fixtures.

Checks cover shared courses, normalized code conflicts, unknown and known offering duplicates, namesake instructors, foreign keys, invalid values/domains, resource-type deactivation, RLS and denied application access. These are catalogue integration checks, not full Supabase API, concurrency-load, or production tests. The migration was applied to main local Supabase on 25 November 2026; its history entry and all 12 public tables were verified. It must not be rewritten after application.
