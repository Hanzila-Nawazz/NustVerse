# `frontend/src/lib/student-email.ts`

Server-only rule for one account per student (owner decision 12 December 2026).

- `canonicalEmail(db, email)` returns `<local>@student.nust.edu.pk` when the local part is `name.<programme letters><2-digit year><school abbreviation>`, the domain is active and mapped to that school, exactly one school has the abbreviation, and student.nust.edu.pk is active. It returns any other address unchanged. The result never depends on an account.
- `studentSchool(db, email)` returns the school for a student.nust.edu.pk address. The school must be the only one with that abbreviation and must have a mapped email domain. NICE domains map to SCEE, so a `nice` suffix does not lock. Callers pass verified addresses only.
- `assertStudentSchool(db, userId, email, schoolId)` throws `schoolLocked()` unless the school matches or the user has an approved override for student.nust.edu.pk.

The rule picks an address. It proves nothing about ownership, so callers must not grant access, link accounts or set a password from it.
The database triggers enforce mapped domains only. The API role is the only writer of profiles, so the API applies the suffix lock.
