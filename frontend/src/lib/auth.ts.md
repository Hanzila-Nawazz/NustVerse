# `frontend/src/lib/auth.ts`

## Exports and dependencies
Import server-only, jose, pg, errors, redis. Export type Guard = Public|Token|Verified|Student|Owner|Reviewer|
Admin|Appeal|Internal|Hook; Actor {id:string;emailVerified:boolean;complete:boolean;suspended:boolean;
roles:RoleCode[];scopes:ModeratorScope[]}; authenticate(req):Promise<Actor>; authorize(actor,guard):Promise<void>;
loadActor(tx,sub,sessionId?,requireAzure?):Promise<Actor>; requireOwner(tx,actor,resourceId,revisionId?,fileId?):Promise<void>;
requireReviewer(tx,actor,resourceId):Promise<void>; invalidateActor(id):Promise<void>.
Verify Bearer signature, exact issuer/audience, exp, nbf, iat, UUID sub, UUID session_id and supported algorithm allowlist.
Require a nonempty protected header `kid` for asymmetric tokens. Resolve it through
`SUPABASE_JWKS_URL` with the jose remote key set, bounded timeout, TTL and refresh on
unknown key IDs after a one-second cooldown. `SUPABASE_JWT_ALGORITHMS` defaults to ES256
and can also allow RS256. HS256 requires APP_ENV=local, an explicit shared secret and no JWKS URL.
For signed requests, call app_private.auth_session_active to reject revoked or expired sessions. Internal actor reloads may omit sessionId.
Read current profile, roles and effective email verification from PostgreSQL. OAuth sessions require
a provider-owned Azure identity for the NUST tenant with a verified matching email on an active exact domain. No role from user_metadata or
raw Kong consumer headers. Token allows absent profile/unverified/suspended for self state/logout only.
Verified requires confirmed email and no suspension, even before profile completion. Student also requires
programme_id/admission_year and active student role. Appeal allows suspended existing verified profile.
Reviewer resource access uses can_moderate_course or administrator; catalogue stage rules use
review_catalogue_request, whose first stage requires actual moderator scope even if admin. Owner guard still
requires Student. Return 404 for nonowned private resource/file. Internal network reachability is mandatory;
client-supplied forwarded/IP headers never establish network trust. Hook uses signature verifier separately.
Fresh DB reads on privileged reads and every protected write, not cached authorization. Short cached profile
DTOs cannot permit stale role/suspension writes. Redis outage never bypasses authorization.
Tests: tampered/expired/wrong issuer/aud/nbf/kid, rotation, local-only HMAC, missing profile, suspended appeal,
role spoofing, cross-programme moderators, batch recorded without filtering papers, non-self publication.

## API core type clarification
Actor also includes hasProfile:boolean, derived from the actual profiles row. Token may have no profile;
Appeal requires an existing verified profile while allowing suspension. This flag never comes from JWT metadata.

## Custom roles - 12 December 2026
`loadActor` adds `permissions`: merged rows from the actor's custom (non-system) roles. `authorize` lets Admin pass with any catalogue, users or settings flag and Reviewer with any admin-module or review flag. Since migration 20261212000600 `app_private.has_role(uid,'administrator')` is true only for the built-in role, and the settings, support-request and catalogue-request helpers check `app_private.has_permission` themselves, so the API module check is no longer the only fence on those paths. `requireReviewer` therefore passes only built-in administrators or in-scope moderators. `requestPermission(guard, method, path)` maps Admin paths to catalogue, users, settings or review and every Reviewer route to review; GET/HEAD is view, DELETE is remove, other methods are edit. `customRoleCheck` runs in `apiRoute` right after `authorize` and returns 403 when the custom role lacks the module and action, when an Admin path is unmapped, or when the request writes role definitions or role grants. It does nothing for system administrators, for system moderators with scopes on review routes, or for non-staff guards.

## Browse, upload and effective permissions - 12 December 2026
`effectivePermissions(actor)` returns per-module flags: built-in administrators get everything; plain students and built-in moderators keep full browse and upload; a student holding any custom role gets browse and upload only from the OR of the custom roles; review adds view and edit for scoped built-in moderators. `customRoleCheck` now also covers Student, Verified and Owner routes for custom-role holders, mapping operations to browse or upload (`studentOperationModules`; `downloadURL` counts as view). Unlisted operations stay open. `reviewsByScope(actor)` marks built-in moderators and custom review holders for scope-based queues. `apiRoute` passes the operationId.
