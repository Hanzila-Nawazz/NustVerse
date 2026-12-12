# `frontend/tests/student-tags.test.ts`

Unit tests for `POST /api/v1/tags` (createTag): body validation (2-24 characters, letters, digits, hyphen, single spaces, strict object), name normalisation, insert with `created_by`, return of an existing tag in any case, 409 `tag_inactive`, the per-student rate limit (checked before any transaction) and the actor requirement. `listTags` visibility: students get only tags with `created_by` NULL or their own; moderators, administrators and custom roles with catalogue view get every tag. Synthetic data and mocked database only.
