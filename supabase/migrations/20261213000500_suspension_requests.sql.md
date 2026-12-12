# Suspension requests

Adds three settings (`accounts.held_upload_limit`, `accounts.report_limit`, `accounts.flag_days`), the table `public.suspension_requests` and two read functions.

`app_private.account_flag_evidence(user)` lists what counts against an account, one row per resource. A held upload counts until a reviewer publishes it. A report counts until a reviewer dismisses it. An administrator's decision on a request, or lifting a suspension, starts the count again.

`app_private.flagged_accounts(user)` returns the accounts at or over a limit. Several reports from one student count once.

Only `nustverse_api` may use the table and functions. Nothing in this migration suspends an account. Apply it before deploying the API that reads it.
