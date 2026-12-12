# `frontend/tests/custom-roles.test.ts`

Unit tests for custom roles: the request to module and action mapping, the central `customRoleCheck` (system roles unchanged, granted module and action allowed, everything else 403, role writes kept with system administrators, denial before the operation runs through `apiRoute`), the coarse guard, slug and audit id helpers, input validation, and the role operations (create with audit, 409 conflict, 409 role_locked, 409 role_in_use, 404, holder cache invalidation). Synthetic data and mocked database only.
