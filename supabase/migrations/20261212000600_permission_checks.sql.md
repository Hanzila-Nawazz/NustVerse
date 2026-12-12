# Permission checks in the database

Moves custom-role module checks into the database. Before this, `app_private.has_role(uid,'administrator')` returned true for any custom role with a catalogue, users or settings flag (migration 20261212000300), so a "Catalogue editor" also passed the settings and support-request helpers and only the API stopped it. Additive and idempotent: only `CREATE OR REPLACE FUNCTION`, grants and comments. Applied twice to the local Compose database.

Numbered 0600 because 20261212000500 is already taken by `search_match_total`.

## New helper

`app_private.has_permission(user_id uuid, module text, action text) returns boolean`

- False unless the user is an active student (suspension removes everything, as with `has_role`).
- False for an unknown action (anything other than view, edit, remove) and never NULL.
- Built-in administrator: true for every known module and action.
- Everyone else: OR of the held roles' `role_permissions` rows for that module and action. This covers built-in student and moderator rows as well as custom roles. The database is therefore looser than the API on browse and upload for students holding a custom role, but no database helper gates browse or upload today.
- Executable by `nustverse_api` only.

## Changed

| Function | Before | After |
| --- | --- | --- |
| `app_private.has_role(uuid,text)` | `'administrator'` also true for custom roles with catalogue, users or settings flags | `'administrator'` means the built-in role only. The custom review branch for `'moderator'` is kept (scopes, `can_moderate_course`). |
| `app_private.patch_app_setting(uuid,text,jsonb,text)` | `is_active_student AND has_role(actor,'administrator')` | `has_permission(actor,'settings','edit')` |
| `app_private.review_support_request(uuid,uuid,boolean,text)` | `has_role(actor,'administrator')` | `has_permission(actor,'users','edit')` |
| `app_private.review_catalogue_request(uuid,uuid,text,text,uuid)` | pending_admin stage: `has_role(actor,'administrator')` | pending_admin stage: `has_permission(actor,'catalogue','edit')`. The moderator stage is unchanged. |

Function bodies otherwise match the live definitions. The 42501 error code is kept (the API maps it to 403); only the message text changed.

## Checked, unchanged

- `app_private.review_resource`: review module, not catalogue, users or settings. It still uses `has_role(actor,'administrator')` for the escalation and hidden-to-published override, which is now built-in administrators only, matching the API.
- `app_private.change_own_batch`: mentions administrator only in an error message.
- `app_private.review_batch_change`: no longer exists (replaced by `review_support_request`).
- `app_private.can_moderate_course`: uses `has_role(...,'moderator')`, unchanged.
- No RLS policy calls `has_role`.

## Rules kept

- Last active administrator protection and "only built-in administrators define roles or grant roles" stay in the API (`protectAdmin`, `customRoleCheck`) and still count only the built-in administrator role.
- Direct catalogue, user and settings table writes (`writeCatalogue`, suspend, role grants and similar) run as `nustverse_api` without an actor in the session, so they are still gated by the API only.

Test: `supabase/tests/custom_roles.sql` (rolled back), run by `scripts/test-api-core.sh`. A custom "catalogue-curator" (catalogue view and edit) approves a pending_admin catalogue request and gets 42501 from `patch_app_setting` and `review_support_request`. A plain student fails all three. The built-in administrator passes all three.
