# Auth email policy and session validity

Apply after `20261206000400`. Add `app_private.assert_email_change(uuid,text)` to check
the active allowlist and the user's existing school or an override for the destination domain.
The API can run the assertion before sending email. Auth triggers recheck pending and adopted
addresses, using the existing academic identity advisory lock to serialize domain changes and
profile edits. GoTrue owns verification expiry and the two-inbox protocol.

Add the boolean `app_private.auth_session_active(uuid,uuid)` lookup for the protected API.
GoTrue's password update revokes other sessions. The lookup rejects revoked or expired sessions
while their JWTs still have valid signatures. The API has EXECUTE on both helpers. Neither
helper grants Auth schema access or exposes Auth rows or token columns.

Test restricted-role access, denied domains and schools, policy changes during confirmation
and session ownership, expiry and revocation. Preserve all earlier migrations.
