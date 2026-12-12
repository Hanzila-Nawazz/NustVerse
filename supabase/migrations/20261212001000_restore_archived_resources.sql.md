# Restore archived resources

Replaces two functions and changes no data.

- `app_private.resource_state_guard` allows `archived` to `published`. The existing publication checks still run.
- `app_private.review_resource` accepts `published` for an archived resource from an administrator who is not the uploader, the same rule as for a hidden resource.

If the same file was uploaded again while the first copy was archived, the restore fails on the duplicate file claim and the API returns 409 `conflict`.

Apply the migration before deploying the API and web.
