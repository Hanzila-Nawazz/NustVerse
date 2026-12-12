# Report resolution

Adds three nullable columns to `public.resource_reports`: `resolved_at`, `resolved_by` (a profile) and `resolution_reason`. A report is open while `resolved_at` is NULL. The `resource_reports_resolution_complete` check keeps the three columns all NULL or all set, with a reason of 3 to 2000 characters. The partial index `resource_reports_open_idx` serves the open-report lookups.

`nustverse_api` gets UPDATE on the three columns only. The API sets them in two places, and both write an audit entry:

- `POST /api/v1/moderation/reports/{resourceId}/dismiss` resolves every open report on a resource that stays published or hidden.
- A moderator decision of `hidden` or `archived` through `POST /api/v1/moderation/resources/{id}/review` resolves open reports in the same transaction.

The automatic hide at the report threshold does not resolve reports, so moderators still see them in the reports list.

`app_private.hide_after_reports()` is replaced so only open reports count toward `report_hide_threshold`. Without this, the next single report after a dismissal would hide the resource again.

The migration is idempotent (`IF NOT EXISTS`, guarded constraint, `CREATE OR REPLACE`) and adds no table. Apply it before deploying the API that reads `resolved_at`; the hosted database needs it too.
