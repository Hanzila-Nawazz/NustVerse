# `frontend/src/lib/student-email.ts`

Server-only rules for student addresses (owner decision 12 December 2026): email always goes to the typed address, and a student's addresses with the same name part open one account.

- `studentAddresses(db, email)` returns the typed address first, then the same student's other addresses. It calls `app_private.student_addresses`. The local part must be `name.<programme letters><2-digit year><school abbreviation>`, exactly one school may have the abbreviation, and the typed domain must be student.nust.edu.pk or an active domain of that school. Any other address returns alone.
- `studentAccount(db, email)` returns the profile that the address opens, through `app_private.student_account`, or null. Only verified addresses with a profile count. Callers grant access only after the caller's own address is verified.
- `studentSchool(db, email)` returns the school for a student.nust.edu.pk address. The school must be the only one with that abbreviation and must have a mapped email domain. NICE domains map to SCEE, so a `nice` suffix does not lock. Callers pass verified addresses only.
- `assertStudentSchool(db, userId, email, schoolId)` throws `schoolLocked()` unless the school matches or the user has an approved override for student.nust.edu.pk.

The pattern is also in `app_private.student_addresses`; change both together.
The database triggers enforce mapped domains only. The API role is the only writer of profiles, so the API applies the suffix lock.
