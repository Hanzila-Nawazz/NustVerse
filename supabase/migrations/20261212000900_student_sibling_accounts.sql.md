# Student sibling accounts

Adds two read-only functions and changes no data.

- `app_private.student_addresses(address)` returns the address itself followed by the same student's other addresses: `student.nust.edu.pk` and the active domains of the school named in the address. Staff addresses, unknown or ambiguous school suffixes, and domains of another school return only the address itself.
- `app_private.student_account(address)` returns the profile to open for a verified address: its own profile, or the oldest profile that belongs to one of the student's other verified addresses. It returns NULL when there is none.

`student_account` reads `auth.users`, which the API role cannot read on the hosted project, so it runs as its owner. Only `nustverse_api` may call the two functions.

Anyone who controls either inbox of a student can open that student's account. This is the owner's decision. Apply the migration before deploying the API that calls these functions.
