# Microsoft identity policy

`app_private.azure_account(uuid)` reads Azure identity data populated by GoTrue from the signed Microsoft ID token. It checks the exact NUST tenant and issuer, the active allow-listed email domains, case-insensitive account address equality, and provider email verification. The API role can execute the bounded lookup. Browser roles have no execute grant or access to the managed tables through this migration.

`app_private.auth_user(uuid)` uses Azure verification when the account confirmation timestamp is absent. The profile and school transfer checks use that same projection. Email-only users continue to use the Supabase confirmation timestamp. Apply this migration before updating the API.
