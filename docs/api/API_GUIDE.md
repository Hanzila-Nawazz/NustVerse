# NustVerse API handoff

The backend is API only. A separate client consumes Next.js through Kong. NATS JetStream connects the Go file-check and notification workers and the Python content-check worker. Application requests use Kong, and binary transfers use the signed object origin returned by the API.

## Addresses and contracts

| Purpose | Local address |
| --- | --- |
| Gateway origin (`base_url` in Postman) | `http://127.0.0.1:8000` |
| Business API | `http://127.0.0.1:8000/api/v1` |
| Swagger UI | `http://127.0.0.1:8000/api/docs` |
| Canonical Swagger route | `http://127.0.0.1:8000/api/v1/docs` |
| Live OpenAPI JSON | `http://127.0.0.1:8000/api/v1/openapi.json` |
| Local confirmation mailbox | `http://127.0.0.1:8025` |
| Signed object URLs | `http://127.0.0.1:9000/...` |

[openapi.yaml](openapi.yaml) covers all 120 canonical operations, including two private operations. The Swagger operation records `/api/docs` as an `x-aliases` entry. Swagger bundles local assets and makes no CDN or remote validation request. For the AKS target, set the same collection variable to the HTTPS API origin. Signed URLs use a separate HTTPS files origin. See the [AKS runbook](../deploy/AZURE_AKS.md).

Import [NustVerse.postman_collection.json](NustVerse.postman_collection.json) as a Postman v2.1 collection. It contains every canonical operation, the Swagger alias, a direct signed PUT example, additional Auth callback examples, and saved synthetic settings and reviewer queue responses. Run individual requests in the order below. Running the whole collection is unsuitable: examples include privileged writes, deletions and private callbacks. No runner automatically creates administrator privileges.

Set `base_url` to the gateway origin without `/api/v1`. Set `email` to a synthetic account on an active allowed domain, and set `password` locally (8-128 characters, including a letter and digit). Credentials and token variables ship empty. Set `id`, `revisionId`, `fileId`, `programmeId`, `schoolId`, `aliasId` and body UUIDs from actual local responses for the operation you are testing. Synthetic UUIDs illustrate shape; use records from your local catalogue rather than assuming those IDs exist. Optional query parameters are disabled initially. DELETE requests for administrative unlink/revoke/removal operations can require a JSON reason body.

## Authentication and onboarding

1. `GET /auth/allowed-domains` returns active exact domains. The local smoke suite provisions synthetic fixtures; do not use real student data. A domain school mapping constrains profile programme selection after email verification; it never grants roles.
2. `POST /auth/register` with `{"email":"student@example.test"}` returns `202 {"verification_required":true,"email":"student@example.test"}`. The email always goes to the typed address. A student's addresses with the same name part, such as `aakbar.bese24seecs@seecs.edu.pk` and `aakbar.bese24seecs@student.nust.edu.pk`, open the same account once each is verified. Duplicate signup deliberately has the same accepted response and mails a password reset link to that inbox. Disallowed domains return 422. Registration does not return a session.
3. Open the confirmation message in Mailpit. The link targets `AUTH_CONFIRM_REDIRECT_URL` (default future client `http://127.0.0.1:3001/verify`) with `token_hash` and `type=signup`. No client page is included. Copy the hash into Postman's `token_hash`, then `POST /auth/verify` with `{"token_hash":"{{token_hash}}","type":"signup","password":"{{password}}"}`. The password is chosen here, not at registration, so nobody can plant one on an address they do not own. Confirmation expires after 24 hours by default. `POST /auth/resend` requests another message without revealing account existence.
4. Successful signup verification, login and refresh return `access_token`, `refresh_token`, `expires_in`, `token_type:"bearer"` and `user:{id,email_verified}`. Postman saves the tokens on HTTP 200 when the response includes both tokens. Use `POST /auth/login` for subsequent password login and `POST /auth/refresh` with the latest refresh token. Refresh replaces both saved tokens. Keep real credentials out of shared exports and source control.
5. Send `Authorization: Bearer <access_token>` to protected API calls. The API uses explicit bearer tokens. The client should refresh before expiration using `expires_in` and handle refresh failure by signing in again. `POST /auth/logout` returns 204 and revokes the current session. The API rejects its access token after revocation. Clear client tokens on logout.
6. `GET /me/profile` works before profile completion. Fetch `/catalogue/campuses`, `/catalogue/schools?campus_id=...` and `/catalogue/programmes?school_id=...` using the verified token. `PUT /me/profile` with display name, programme UUID, admission year and both visibility booleans completes onboarding. Campus and school derive from the programme. Use the school constraints below to select the programme. Do not send roles, school/campus IDs or password fields.

```json
{
  "display_name": "Synthetic Student",
  "programme_id": "<programme UUID from catalogue>",
  "admission_year": 2026,
  "show_section": false,
  "show_residence": false
}
```

## Microsoft sign-in

1. Generate a random PKCE verifier (43 to 128 URL-safe characters) in the client. Base64url-encode its SHA-256 digest without padding. Send `{redirect_origin,code_challenge}` to `POST /auth/oauth/azure/start`. The origin must exactly match a configured web origin. The API returns `authorize_url` with Azure, PKCE S256, and the web origin's `/auth/callback`.
2. Navigate to the returned URL. The web keeps the verifier for one use in the initiating tab's session storage, which works across the configured web and API origins without a cross-site cookie. Supabase returns a one-time `code` on success.
3. Send `{code,code_verifier}` to `POST /auth/oauth/callback`. It returns the login token shape. A rejected or expired proof returns `401 oauth_code_invalid`. A missing Azure identity, a different tenant, an inactive or unlisted exact domain, and an unverified or mismatched email return 403 with a specific error code. The API attempts to revoke policy-denied sessions and retains account records.
4. Use `GET /me/profile` and the regular profile completion flow. The caller stays incomplete until `PUT /me/profile` creates the academic profile and the database assigns Student. Azure policy is also checked on protected API requests, including for existing Azure-linked accounts. Treat the verified Azure identity email and the Supabase account email as a pair when investigating a sign-in failure.

The local Compose Auth service lacks Azure. Use the mocked API tests for code exchange and the [AKS runbook](../deploy/AZURE_AKS.md#test-microsoft-sign-in) for hosted acceptance.

## Account email and password

The client callback is `/verify?token_hash=…&type=…`. Let the user confirm the action before sending the hash, so automated email previews can open the page safely. Keep hashes and codes out of logs, analytics, and shared Postman exports. Invalid, expired, and consumed verification links return `401 unauthorized`.

| Action | API and client behavior |
| --- | --- |
| Resend signup confirmation | `POST /auth/resend` with `{email}`. The generic `202 {"verification_required":true,"email":"..."}` is sent before delivery is attempted. Open the latest link and submit type `signup` with the chosen `password`. |
| Request and complete a password reset | `POST /auth/password-reset` with `{email}`. A valid request that passes the API rate limit returns `202 {"accepted":true,"email":"..."}` for any address, before delivery is attempted. A student who only has a sign-in on their other address gets a `type:"signup"` link, which also asks for a password. On the callback, collect a new password and send `{token_hash,type:"recovery",password}` to `POST /auth/verify`. Use 8 to 128 characters with at least one letter and digit. The response contains the recovery session after the password changes. Supabase revokes other sessions and their access and refresh tokens stop working at the API. If verification consumed a link before a failed update, request a fresh link. |
| Change email address | With a verified bearer session, `POST /auth/email-change` with `{email}` returns 202. The destination must belong to an active allowed domain. A mapped domain must match the existing programme school or have an approved override for that exact domain and school. The API returns `422 email_domain_not_allowed` or `422 school_locked_to_email_domain` for a failed preflight. Submit each inbox link using `{token_hash,type:"email_change"}`. HTTP 200 with `email_change_pending:true` means one confirmation remains. When it is false, reload `GET /me/profile` to see the new address. Either inbox can confirm first. When the address already opens this account, the API returns 202 and sends nothing. A session signed in with the student's other address gets `409 main_address_required`. |
| Change password while signed in | `PATCH /auth/password` accepts `{password,nonce?}` and returns 204. A recent verified session can change the password immediately. If Auth returns `403 reauthentication_required`, send `POST /auth/reauthenticate` with the same bearer token and an empty body, then retry the password change with the emailed code as a string in `nonce`. An invalid code returns `403 reauthentication_invalid`. A password Auth refuses returns `422 password_weak`, `password_leaked` or `password_unchanged`. In Postman, fill `new_password` first. When requested, set the local `nonce` variable and add `"nonce":"{{nonce}}"` to the request. |

`POST /auth/verify` also accepts `invite` and `magiclink` callbacks when Supabase issued the link. They return ordinary session tokens. The API has no invite or magic-link issuance endpoint. Administrators grant roles to existing accounts through the audited role API. Supabase uses the same proof family for magic links and recovery. The client follows the callback type and submits a new password only for a recovery link.

Public email requests return a generic acceptance even when the provider suppresses delivery. API validation and rate limits still apply. Consult the email provider configuration if delivery repeatedly fails.

## Domain school lock and school-change requests

Registration checks exact active email domains. Administrators list all mappings with `GET /admin/domains`; `POST /admin/domains` takes `domain`, optional `school_id`, and `reason`. Use `PATCH /admin/domains/{id}` with a reason and `is_active`, `school_id` or `clear_school:true`. Deactivating a domain blocks new signup. Explicitly clearing the mapping removes its school restriction. A remap that would leave an existing profile outside its allowed schools returns `422 school_locked_to_email_domain`. Domain edits are audited.

School transfer uses the existing profile and support routes.

`GET /me/profile` returns private onboarding fields:

| Field | Client use |
| --- | --- |
| `locked_school_id` | Restrict programme choices to this school plus approved schools. Omitted when the verified domain has no school mapping, including a NULL mapping. A student-pattern address on `student.nust.edu.pk` takes the school from its suffix. |
| `approved_school_ids` | Exact schools approved for this user and current verified email domain; the implementation returns an empty array when none exist. |
| `programme_id`, `school_id`, `campus_id` | Current academic hierarchy, derived from the programme; optional before onboarding. |

These constraints are absent from public `/users/{id}` responses. NULL domain mappings allow any active programme hierarchy. A mapped domain keeps its school restriction even if the domain is deactivated. The server enforces the lock on initial creation and subsequent profile changes; disabling a client control is insufficient. Overrides do not follow an email-domain change and do not grant arbitrary schools. All selected programmes, schools and campuses must remain active.

1. Complete a profile in the domain school first. Support intake requires a verified account and an existing profile (`Appeal`), so it is unavailable to an account with no profile. Suspended accounts with profiles can still submit and list their own requests.
2. Choose an active target school from the catalogue. In Postman set `schoolId`, then use `createSupport` with the body below. The request must omit `requested_year`. The server supplies the requester and captures the verified domain. Do not send `user_id` or `school_change_domain`.

   ```json
   {"category":"school_change","requested_school_id":"{{schoolId}}","reason":"Transferred to the requested school"}
   ```

3. `POST /me/support-requests` returns 201 with `id`, `user_id`, `category`, `requested_school_id`, `reason`, `status:"pending"` and `created_at`. Read your own requests through `GET /me/support-requests`. Request details cannot be edited. Only one pending school-change request is allowed per student, across target schools; another returns `409 conflict`.
4. An administrator with their own session calls `GET /admin/support-requests?category=school_change&status=pending`. This queue includes requester name/email. Set Postman's `id` to the support request ID, then `POST /admin/support-requests/{id}/review` with `{"approve":true,"reason":"School transfer verified"}` or `{"approve":false,"reason":"Transfer could not be verified"}`. Either decision requires a nonblank reason, at most 2000 characters. Review returns 200 with the request, decision status, `reviewed_by`, `reviewed_at` and `review_reason`. Students and moderators without administrator privileges cannot review.
5. Approval creates an audited override for exactly the requester, captured domain and requested school. It does not change the profile or select a programme. Switch back to the student's session, re-fetch `/me/profile`, then submit `PUT /me/profile` with a programme from the approved school and the ordinary profile fields. A cross-campus programme derives its new school and campus automatically. Keep the existing admission year; batch changes use their dedicated endpoint/support policy. Rejection grants no override.

A mismatch returns `422 school_locked_to_email_domain` with `details.next_action` directing the user to the support flow. An already reviewed request returns `409 invalid_state`. If the verified requester domain changed before approval, review returns `409 school_change_domain_changed` without granting an override; an administrator can reject the stale pending request, then the student can submit a fresh one. There is no student cancellation endpoint. Invalid/missing school IDs, inactive target hierarchies, blank reasons and category/field mismatches return 422. Other categories forbid `requested_school_id`; only `batch_correction` requires `requested_year`. Named Swagger request examples include school change, batch correction, feedback, approval and rejection. The Postman intake example defaults to school change.

Most operations require verified email, an active account, a complete academic profile and the Student role. `Token` guards allow onboarding reads/logout; `Verified` guards allow initial catalogue/profile setup. `Owner` additionally checks contribution ownership and file lineage. `Reviewer` requires a current moderator scope or administrator role; each resource and review stage has further checks. `Admin` requires administrator. Scoped moderation follows programme-course membership; batch is stored but does not filter papers. No self-approval. Catalogue requests pass moderator then administrator stages, so administrator status alone cannot complete the first stage. Suspended users with existing profiles can use their own support endpoints (`Appeal`). Roles are checked freshly by the server, not trusted from client state.

The signed `POST /auth/hooks/before-user-created` callback and `GET /readyz` are server-only. Kong returns 404 for both. Hook examples require real Standard Webhooks signatures and private server access; placeholder headers are deliberately invalid. Keep hook keys and direct Next access server-side. Compose uses the signed HTTP hook. Under the AKS setup, Supabase Auth uses the native PostgreSQL hook `public.nustverse_before_user_created` for the same registration rule.

## Runtime settings and reference lists

`GET /admin/settings` returns the full registry in key order as `{"items":[...]}` without pagination. Build the settings form from each row's `key`, `value_type`, `value`, `default_value`, `description`, and optional `min_value`, `max_value` and `allowed_values`. `updated_at` and optional `updated_by` show the last write. These routes require an administrator session.

Send `PATCH /admin/settings/{key}` with a native JSON `value` and a nonblank `reason` (up to 2,000 characters). Change Postman's `key` variable together with the request body when switching settings. Swagger includes examples for these keys:

| Key | Example value | Validation |
| --- | --- | --- |
| `uploads.daily_limit` | `12` | Integer from 1 to 500. Default 15. |
| `content_checks.text_threshold`, `content_checks.image_threshold` | `0.85` | Number from 0 to 1 inclusive. Default 0.85 for each. |
| `content_checks.action` | `["hold"]` | Nonempty enum list. `hold` is the only supported choice. |

For example, send `{"value":12,"reason":"Adjust the local pilot quota"}` with `key=uploads.daily_limit`. A successful PATCH returns the updated setting as HTTP 200. A well-formed unknown key returns `404 not_found`; a malformed key returns 400 and invalid values return `422 validation_error`. A changed value records `setting_updated` under `entity_type=app_setting` with the key, previous and new values, actor and reason. Repeating the same value returns the current setting without another audit entry. Use `default_value` in a normal PATCH to restore the default.

The registry also controls uploads, URL lifetimes, verification age, role and operation rates, pagination, search ranking and suggestions, report hiding and escalation, scan policy, academic rollover, and notification switches and templates. Some API and Go worker callers use snapshots with a ten-second refresh bound. Previously issued signed URLs retain their original deadlines. The native Auth expiry still caps verification. Content scores store the thresholds used when the job completed, so use the values on the result when explaining an earlier decision. Password, file signature, malware, exact-hash, role and clean-download checks are mandatory.

Notification templates use plain text. The setting metadata lists supported placeholders such as `{{title}}` and `{{pending}}`. The worker escapes inserted content before producing HTML. The digest runs once per recipient and local date at or after the configured hour and minute. Turning off email suppresses dispatch for that category while the switch is off. Turning off an inbox setting skips new items of that category.

Administrators create and edit campuses, schools, programmes, courses, instructors, resource types and tags through their existing admin routes. Create terms and offerings through the admin collection routes. Correct them through `PATCH /admin/terms/{id}` and `PATCH /admin/offerings/{id}`. Supply a reason with each correction. Terms accept season and year. Offerings accept term and instructor, including explicit null to clear either field, while retaining the course. Merge duplicate offerings in the same course using the merge operation. For historical catalogue entries, use `include_inactive=true` where supported, including the offerings list.

## Profile pictures

Paths are relative to `/api/v1`. All three operations need a verified, active account with a saved profile; without a profile they return `403 profile_incomplete`.

1. `POST /me/avatar/upload-url` with `{"content_type":"image/png","byte_size":<file size>}`. Allowed types are `image/jpeg`, `image/png` and `image/webp`; size is 1-2,097,152 bytes (2 MiB). Keep `upload_key` and `upload` from the 201 response. The signed PUT is valid for at most 10 minutes.
2. PUT the raw bytes to `upload.url` using exactly `upload.headers` (a browser drops `Content-Length` and sends the file body). Never send the API bearer token to storage.
3. `PUT /me/avatar` with `{"upload_key":"<key>"}` straight away; there is no waiting period. The API copies the checked bytes into a private avatar bucket, verifies JPEG, PNG or WebP magic bytes that match the declared type, and returns the updated profile. A key from another account returns `403 forbidden`; a missing, oversized, SVG or mislabelled file returns `422 invalid_upload` (request a new URL and upload again).
4. `DELETE /me/avatar` removes the picture and returns the profile. Repeating it is safe.

`GET /me/profile`, `PUT /me/profile`, the avatar operations and `GET /users/{id}` return `avatar_url`: a signed inline URL valid for at most 300 seconds, or `null`. Use it directly in an image element without API headers and refetch the profile for a fresh URL. Resource lists and uploader names do not carry avatars. Upload-URL and set operations use the signing rate limit.

## Custom roles

Administrators can define extra roles beside the three built-in ones (student, moderator, administrator).

1. `GET /admin/roles` lists every role with `name`, `code`, `is_system`, its `permissions` rows and `user_count`.
2. `POST /admin/roles` with `{"name":"Study lead","description":"...","permissions":[{"module":"catalogue","can_view":true,"can_edit":true,"can_remove":false}],"reason":"..."}`. The code is a lowercase hyphen slug of the name; a taken code returns `409 conflict`. Modules: `browse`, `upload`, `review`, `catalogue`, `users`, `settings`.
3. `PATCH /admin/roles/{code}` changes name, description or the whole permission set. `DELETE /admin/roles/{code}` with `{"reason":"..."}` removes an unused custom role. Built-in roles return `409 role_locked`; a role still held by users returns `409 role_in_use`.
4. `GET /admin/roles/{code}/users` lists holders. Assign or remove a role with the existing `POST /admin/users/{id}/roles` and `DELETE /admin/users/{id}/roles/{role}`; any code except `student` is accepted.

A holder of a custom role reaches admin and review routes only for the granted module and action: GET is view, POST, PUT and PATCH are edit, DELETE is remove. Anything else returns `403 forbidden`. Role definitions and role grants stay with built-in administrators.

Browse and upload are narrowed too. Once a student holds any custom role, browse (search, resource pages, signed downloads, bookmarks, helpful votes, reports, course pages and follows, public profiles) and upload (drafts, revisions, uploads, submit, metadata edits, own uploads, quota, catalogue requests) come only from that student's custom roles. A signed download counts as view. Profile, notifications, settings, sign-in and dashboard stats stay open. Built-in moderators and administrators keep full access.

`GET /me/permissions` returns `{is_admin, is_moderator, has_custom_role, modules:{browse,upload,review,catalogue,users,settings:{view,edit,remove}}}`. Use it to choose navigation and hide controls; the API still enforces every rule.

Moderator scopes (`PUT /admin/users/{id}/moderator-scopes`) also work for users holding a custom role with review view or edit. They then see the same scoped queues as moderators.

## Contribution and upload flow

Paths below are relative to `/api/v1`. Catalogue UUIDs must be active and related correctly. An offering identifies course + term + instructor; unknown term/instructor are represented by absent values on read and nullable IDs when administrators create an offering. Resource type describes purpose, not file format.

1. `GET /me/upload-quota` shows today's quota. `POST /resources/drafts` saves metadata (`title`, `offering_id` or `offering`, `resource_type_id`, optional `description`, up to five distinct `tag_ids` by default). `offering` is `{course_id, term_id?, instructor_id?}` for any active course: the API finds or creates that offering, so it does not have to exist first. Leave out the term or instructor when not known. Draft fields may be incomplete. Keep the returned resource `id`. Use `PATCH /resources/{id}/draft` for corrections. Submission requires a 5-120 character title and resolved required catalogue options.
2. `POST /resources/{id}/revisions` creates a revision. A file revision uses `{"content_kind":"files","confirm_sharing_rights":true}`. A link revision uses `{"content_kind":"link","link_url":"https://example.test/notes","confirm_sharing_rights":true}`. Keep its revision `id`. A revision is either files or one HTTP(S) link without embedded credentials. Link checks do not fetch external URLs.
3. With default upload policy, for files call `POST /resources/{id}/revisions/{revisionId}/upload-urls` once per slot (1-5) with `slot`, `original_name`, `byte_size`, optional `content_type`. Supported extensions: PDF, DOCX, PPTX, XLSX, JPG/JPEG, PNG and ZIP; each file is 1-26,214,400 bytes (25 MiB). Signatures are checked later, so renaming a file cannot bypass validation. Save `file_id`, `session_id`, `upload.url`, `upload.headers`, `upload.method` and `expires_at` from each response.
4. PUT raw bytes directly to `upload.url` before expiry, using exactly `upload.headers`. Do not use multipart/form-data or send the API bearer token to MinIO. Default signed PUT lifetime is 10 minutes. The collection includes a binary PUT example: choose your local file, update the headers, and copy the returned URL into `upload_url`. A browser client uses the returned URL and headers directly; MinIO CORS allows configured exact client origins.
5. As soon as the PUT succeeds, `POST /resources/{id}/revisions/{revisionId}/files/{fileId}/complete` with `{"session_id":"<session UUID>"}`. Completion verifies size/time/ETag and copies the bytes to a server-only quarantine key, so a later PUT on the same link cannot change them; it does not scan synchronously. If the file changes during the copy the call returns `409 upload_not_finalized`; retry it. Do not generate a new signed URL just to retry completion. Deleting a draft/file with a live upload session also returns 409.
6. After every file completes, `POST /resources/{id}/submit` with `{"idempotency_key":"<new UUID>","revision_id":"<revision UUID>"}` returns 202 and a submission ID. Keep and reuse the same key for retries of that submission. Optional `Idempotency-Key` header must match the body. Reusing a key for different work returns `409 idempotency_conflict`. Drafts and replacements do not consume quota; by default first submissions allow 15 new resources per day in `Asia/Karachi`.
7. Poll `GET /resources/{id}/manage` or `/me/resources` at a modest interval and back off on 429/503. Render `processing` for either automated check and `pending_review` while a reviewer decision is outstanding. See [Content checks and moderation](#content-checks-and-moderation).
8. Missing catalogue choices can be requested against the owned draft through `/catalogue/requests`. Resolve those choices before submission.
9. `GET /resources/{id}` reads a published resource. `POST /resources/{id}/files/{fileId}/download-url` with `{"disposition":"attachment"}` returns a clean signed URL valid for five minutes by default. Use `inline` for PDF/image preview. Fetch that URL directly without API authorization headers; obtain a new URL after expiry. Reviewers have a separate scoped clean-preview operation. A metadata read contains file metadata, never raw storage credentials.

`PATCH /resources/{id}/metadata` takes the title, optional nullable description and tag IDs. Preserve the current title and description when editing only tags, since omitting the description clears it. A changed title or description on a published resource sends it back to `processing` and temporarily removes it from public reads and search. Content screening runs again on the existing checked revision. Tag-only edits stay published. Submitting a file or link replacement uses a new revision and also takes the resource out of public views until review.

Students may add their own tags while uploading. `POST /tags` with `{"name":"past paper"}` returns `201 Tag`. The name is 2-24 characters of letters, digits, hyphen and single spaces; it is stored lowercase. An existing tag with the same name (any case) is returned instead of a duplicate. A tag an administrator deactivated returns `409 tag_inactive`. Each student may create 20 tags per hour; more return `429 rate_limited` with `Retry-After`. Use the returned `id` in `tag_ids`.

By default, three distinct reports auto-hide a published resource. Helpful votes and bookmarks are reversible, one per user/resource. See OpenAPI for report categories and operation schemas.

## Content checks and moderation

| Status | Client behavior |
| --- | --- |
| `draft` | Owner can complete the catalogue and revision details and submit. |
| `processing` | File verification and content screening run asynchronously. A published text edit resumes here. |
| `pending_review` | Automated checks completed. All submissions require reviewer approval, including those below the content thresholds. |
| `published` | Eligible students can view the resource, find it in search and request clean signed downloads. |
| `changes_requested`, `rejected` | Review the outcome and reason when available. |
| `check_failed` | The check exhausted its retry policy. Create and submit a new revision to retry. |
| `hidden`, `archived` | Removed from student visibility. An administrator other than the uploader can restore either one with a `published` review decision. `GET /admin/resources/hidden` lists both. |

The Go file worker verifies signatures, runs ClamAV and exact-hash checks, checks for similar titles, and extracts bounded text. The Python worker scores title, description, extracted text, supported images and rendered PDF pages. Links are screened using text supplied with the resource. The workers do not fetch the linked page. Each automated stage uses up to four attempts by default. The packaged text model is strongest on English and may miss abusive Roman Urdu.

1. Call `GET /moderation/queue` with a reviewer token. Use `page`, `per_page`, and optional `course_id` and `school_id`. The items that have been pending longest appear first. Your own uploads are listed with `is_own_upload: true`, but someone else has to approve them. The server applies the current moderator course scope, and routes escalated items to administrators. Administrators can use `GET /admin/moderation/escalated` for escalated items only. Show `pending_since`, `escalation_at`, `is_escalated` and `duplicate_count` from each row.
2. Open `GET /moderation/resources/{id}` using the queue item's `resource_id`. Both queues and the detail may include `content_check`. The response contains `provider` (`local` or `azure`), `text_threshold`, `image_threshold`, `flagged`, and `checked_at`. Missing `text_score` or `image_score` means that modality had no scored input. A score at or above its recorded threshold sets `flagged:true` and `action:"hold"`. Missing `content_check` means there is no recorded result, for example for an older revision. Student and owner responses contain no scores.
3. To view a checked PDF or image while the item is pending, call `POST /moderation/resources/{id}/files/{fileId}/preview-url` with the file ID from detail and use the returned clean URL before expiry. The detail also exposes duplicate candidates, reports and recent audit history. Quarantine objects cannot be previewed.
4. Send `POST /moderation/resources/{id}/review` with `{"decision":"published"}` to approve, or `{"decision":"rejected","reason":"Content does not meet the contribution policy"}` to reject. Use only these actions for a flagged item. Attempting `changes_requested` on a hold returns `409 invalid_state`. Unflagged pending items can also receive `changes_requested` with a reason. Rejection of held content retains the private objects. Refresh the queue and detail after a decision or stale-state error.

Reported resources have their own list. Call `GET /moderation/reports` with a reviewer token, `page`, `per_page` and optional `programme_id`. It returns published or hidden resources that students have reported, with the most reports first and then the oldest first report. The same scope rule as the queue applies, and your own uploads are excluded. Each row has `report_count`, `first_reported_at`, `last_reported_at`, `programme_names` and up to three `latest_reasons` (`category` when the report used one, `details` cut to 200 characters, and `created_at`). Open the row's `resource_id` with `GET /moderation/resources/{id}` to read every report and act on it. If the resource should stay as it is, send `POST /moderation/reports/{resourceId}/dismiss` with `{"reason":"Checked; the file is in the right course"}` (3 to 500 characters). Every open report on it is marked resolved, the decision is audited and the row leaves the list. Hiding or archiving the resource through the review endpoint also resolves its open reports. The automatic hide at the report threshold leaves them open for a moderator. A student who reports their own upload gets `403 own_resource`.

Accounts can be flagged too. `GET /moderation/flagged-accounts` lists accounts at or over the `accounts.held_upload_limit` or `accounts.report_limit` setting within `accounts.flag_days`, with the uploads that count. A reviewer asks for a suspension with `POST /moderation/flagged-accounts/{id}/suspension-requests` and a `reason`. An administrator decides with `POST /admin/suspension-requests/{id}/review` and `approve` true or false. Nothing is suspended until then.

In Postman, `moderationQueue` and `escalated` include saved examples of a text hold. A live call needs an eligible reviewer and an actual pending resource. Use `moderationDetail` and `reviewResource` with that resource's ID.

## Pagination and search

Lists return `{"items":[],"pagination":{"page":1,"per_page":20,"total":0,"has_more":false}}`. `total` may be absent; always use `has_more` to decide whether another page exists. Ordinary list inputs use decimal strings and the active admin policy. Under the baseline policy, `page` defaults to 1 (maximum 500) and `per_page` defaults to 20 (maximum 100). Do not send duplicate or unknown query keys. Optional response fields are usually omitted rather than null; only send null where the request schema allows clearing a field.

`GET /search?q=calculus&page=1&sort=relevance` uses `search.page_size` (default 20, returned in `pagination.per_page`) and accepts only `page` for pagination. Filters are `school_id`, `programme_id`, `course_id`, `instructor_id`, `type_id`, `term_id`, `format`; sort is `relevance`, `newest` or `helpful`. Search is published-only, handles normalized course codes and aliases, and uses SQL full-text/trigram ranking. Administrators can tune ranking and fallback at query time. `/search/suggestions?q=ca` returns at most ten suggestions after two characters by default, subject to the live suggestion settings. Catalogue `include_inactive=true` is administrator-only. Followed-course and inbox lists use the same ordinary pagination shape.

`GET /me/dashboard-stats?weeks_ago=3` returns the student dashboard for a week in the past. `weeks_ago` is an optional whole number from 0 (the current week, the default) to 8; anything else returns 400. `days`, `previous_week` (the week before the selected one), `new_files_by_hour` and `new_files` follow the selected week, and `week_start` is its Monday. `today`, `uploads`, `followed_courses` and `streak_days` always describe the present. The response echoes `weeks_ago`.

## Errors and retries

Next errors use this JSON envelope and `X-Request-ID`:

```json
{"error":{"code":"validation_error","message":"validation error","request_id":"synthetic_request_123","details":{"title":"invalid"}}}
```

`details` is optional. Treat `code` as the machine value and use safe client-facing copy. Keep `request_id` for debugging; never log tokens or signed URLs. Bad path/query is 400, invalid JSON body fields 422, wrong content type 415, and bodies over the default 65,536-byte JSON limit 413. Do not send file bytes through JSON endpoints. Unsupported methods return 405 with `Allow`. Dependency outages return 503 without internal diagnostics.

| Status/code | Client action |
| --- | --- |
| 401 `unauthorized` | Refresh once or sign in; failed confirmation/login can also return this |
| 403 `email_not_verified`, `profile_incomplete`, `account_suspended`, `forbidden` | Show the relevant onboarding, support or permission state |
| 404 `not_found` | Missing, unpublished, inaccessible or private endpoint; do not infer record existence |
| 409 `conflict`, `invalid_state`, `school_change_domain_changed` | For school requests, re-read the request; avoid duplicate intake/review and resolve a stale domain as described above |
| 403 `school_locked` | Draft create/update/submit chose an offering outside the student's locked school (verified school email domain, no approved change). Offer only the student's school; built-in administrators and moderators are exempt |
| 422 `school_locked_to_email_domain` | Retain the current profile; select an allowed programme or request an exact-school override |
| 409 `upload_not_finalized` | The file changed while it was being copied, or a draft/file with a live upload link is being deleted. Retry completion, or delete after the link expires |
| 409 `invalid_state`, `idempotency_conflict`, `unresolved_catalogue_choice` | Re-read state and correct the action; preserve submission retry keys |
| 422 `validation_error`, `invalid_catalogue_choice`, `invalid_upload` | Correct input or upload; do not blindly retry |
| 429 `rate_limited`, `upload_quota_exceeded` | Honor `Retry-After` seconds; quota response is 86400 seconds, with exact current allowance from `/me/upload-quota` |
| 503 `dependency_unavailable` | Back off; preserve idempotency for mutation retries |

Kong may reject a request before Next with `{"message":"..."}` (JWT rejection, rate limiting, private-path denial, unavailable upstream). That response may have no application request ID or error code. Handle status and optional headers even when the application envelope is absent. Private readiness returns `503 {"status":"unready"}`; the Auth hook uses its provider-specific `error:{http_code,message}` format, including HTTP 200 for a signed domain policy denial. Neither is a browser flow.

## Rate limits and browser integration

Next uses Redis for the following per-minute business limits. These defaults are editable in admin settings. Kong enforces its own IP safety ceiling of 1,200 per minute by default on API/auth traffic. Documentation has a separate 120/minute gateway limit.

| Traffic | Default Next limit |
| --- | --- |
| Auth mutations, including verified account changes | 10 per IP |
| Public catalogue hints | 120 per IP |
| Authenticated requests | 120 per actor in the actor's highest role bucket |
| Search and suggestions | 60 per actor, in addition to the role bucket |
| Clean download and preview signing | 60 per actor, in addition to the role bucket |
| Student tag creation (`POST /tags`) | 20 per actor per hour, fixed, in addition to the role bucket |
| Process health and documentation | Independent of Next business limits |

Honor `Retry-After` when supplied; gateway may also expose `RateLimit-*` headers. A gateway and API window can expire at different times, so retry with backoff. The daily upload quota is independent. Do not clear counters to retry a request.

Default exact allowed client origin is `http://127.0.0.1:3001`; the local Swagger origin is `http://127.0.0.1:8000`. Configure `CORS_ALLOWED_ORIGINS` for the actual client origin (`localhost` and `127.0.0.1` are distinct). Allowed API request headers include Authorization, Content-Type, Idempotency-Key and X-Request-ID. Browser preflights are handled centrally; use bearer headers without cross-origin cookies. No frontend code needs database, Auth admin, Redis, NATS, hook or storage secrets.

## Contract maintenance and verification

From `frontend/`, run `npm run docs:generate` after route/schema changes, then `npm run docs:validate`. Generation reads local source only. Validation uses Swagger Parser for OpenAPI 3.1 structure and references with external resolution disabled, parses YAML, checks artifact parity and validates request and response examples plus enabled query examples against the runtime Zod schemas. Runtime references, guard exceptions, statuses and source inventory also have contract tests. Run `npm run build` and `npm run test:smoke` to verify the standalone Swagger alias and CSP without credentials or services. The generated artifacts contain synthetic examples only.

The submitted SRS originals are not in this repository; [the requirements index](../requirements/SRS.md), approved [project context](../../PROJECT_CONTEXT.md), migrations and endpoint contracts supply the traceability below. It maps implemented operations, not a claim that all production capacity/recovery requirements are complete. Remaining release gates are recorded in [database progress](../../DATABASE_PROGRESS.md).

## Endpoint to SRS feature table

All paths below are relative to the gateway origin. Guard names are defined in the onboarding section. The table is generated from the implemented inventory.

<!-- ENDPOINT_TABLE -->
| Method | Endpoint | Operation | Guard | SRS features |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/auth/allowed-domains` | allowedDomains | Public | AUTH1 |
| POST | `/api/v1/auth/register` | register | Public | AUTH1-5 |
| POST | `/api/v1/auth/login` | login | Public | AUTH2-4 |
| POST | `/api/v1/auth/oauth/azure/start` | startAzureOAuth | Public | AUTH1,AUTH3-5 |
| POST | `/api/v1/auth/oauth/callback` | finishAzureOAuth | Public | AUTH1,AUTH3-5 |
| POST | `/api/v1/auth/refresh` | refreshSession | Public | AUTH3-4 |
| POST | `/api/v1/auth/logout` | logout | Token | AUTH3-4 |
| POST | `/api/v1/auth/verify` | verifyEmail | Public | AUTH3-4 |
| POST | `/api/v1/auth/resend` | resendVerification | Public | AUTH3-4 |
| POST | `/api/v1/auth/password-reset` | requestPasswordReset | Public | AUTH2-4 |
| POST | `/api/v1/auth/email-change` | requestEmailChange | Verified | AUTH1 AUTH3-4 |
| POST | `/api/v1/auth/reauthenticate` | requestReauthentication | Verified | AUTH2 SEC2 |
| PATCH | `/api/v1/auth/password` | changePassword | Verified | AUTH2 SEC2 |
| POST | `/api/v1/auth/hooks/before-user-created` | beforeUserCreated | Hook | AUTH1 SEC6-8 |
| GET | `/api/v1/me/profile` | getMyProfile | Token | PROF1-6 AUTH5 |
| PUT | `/api/v1/me/profile` | upsertMyProfile | Verified | PROF1-6 AUTH5 |
| POST | `/api/v1/me/avatar/upload-url` | createAvatarUploadURL | Verified | PROF3 SEC5 SEC7 |
| PUT | `/api/v1/me/avatar` | setAvatar | Verified | PROF3 SEC5 SEC7 |
| DELETE | `/api/v1/me/avatar` | removeAvatar | Verified | PROF3 SEC5 |
| POST | `/api/v1/me/batch` | changeOwnBatch | Student | PROF5 |
| GET | `/api/v1/users/{id}` | getPublicProfile | Student | PROF3-6 SEC7 |
| GET | `/api/v1/users/{id}/resources` | listUserResources | Student | PROF6 RES1 PER4 |
| POST | `/api/v1/me/support-requests` | createSupport | Appeal | PROF5 ADM2 |
| GET | `/api/v1/me/support-requests` | listMySupport | Appeal | PROF5 ADM2 |
| GET | `/api/v1/catalogue/campuses` | listCampuses | Verified | CAT1 PROF1 |
| GET | `/api/v1/catalogue/schools` | listSchools | Verified | CAT1 PROF1 |
| GET | `/api/v1/catalogue/programmes` | listProgrammes | Verified | CAT1-2 PROF1 |
| GET | `/api/v1/catalogue/courses` | listCourses | Student | CAT2-4 SRCH1-2 |
| GET | `/api/v1/catalogue/instructors` | listInstructors | Student | CAT3 |
| GET | `/api/v1/catalogue/terms` | listTerms | Student | CAT3 |
| GET | `/api/v1/catalogue/resource-types` | listResourceTypes | Student | UPL1 ADM1 |
| GET | `/api/v1/catalogue/offerings` | listOfferings | Student | CAT3-4 UPL1 |
| GET | `/api/v1/catalogue/tags` | listTags | Student | UPL1 ADM1 |
| POST | `/api/v1/tags` | createTag | Student | UPL1 |
| GET | `/api/v1/catalogue/courses/{id}` | getCourse | Student | CAT2-4 |
| POST | `/api/v1/catalogue/requests` | createCatalogueRequest | Student | CAT5 UPL6 |
| GET | `/api/v1/me/catalogue-requests` | listMyCatalogueRequests | Student | CAT5 UPL6 |
| GET | `/api/v1/catalogue/requests/queue` | catalogueQueue | Reviewer | CAT5 MOD1 ADM2 |
| POST | `/api/v1/catalogue/requests/{id}/review` | reviewCatalogueRequest | Reviewer | CAT5 ADM2 ADM4 |
| GET | `/api/v1/me/upload-quota` | getQuota | Student | UPL8 |
| GET | `/api/v1/me/dashboard-stats` | getDashboardStats | Student | UPL5-7 RES3-6 NOTF4 |
| GET | `/api/v1/me/permissions` | getMyPermissions | Verified | AUTH5 ADM2 |
| GET | `/api/v1/me/resources` | listMyResources | Student | UPL5-7 PER4 |
| POST | `/api/v1/resources/drafts` | createDraft | Student | UPL1 UPL5-6 |
| GET | `/api/v1/resources/{id}/manage` | manageContribution | Owner | UPL5-7 CHK3-6 |
| PATCH | `/api/v1/resources/{id}/draft` | updateDraft | Owner | UPL5-6 |
| DELETE | `/api/v1/resources/{id}/draft` | deleteDraft | Owner | UPL5 |
| PATCH | `/api/v1/resources/{id}/metadata` | editMetadata | Owner | UPL7 |
| POST | `/api/v1/resources/{id}/revisions` | createRevision | Owner | UPL2-3 UPL7 |
| POST | `/api/v1/resources/{id}/revisions/{revisionId}/upload-urls` | uploadURL | Owner | UPL2 UPL4 |
| POST | `/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete` | completeUpload | Owner | UPL4 CHK7 |
| DELETE | `/api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}` | removeDraftFile | Owner | UPL2 UPL5 |
| POST | `/api/v1/resources/{id}/submit` | submitResource | Owner | UPL1-8 CHK1-7 |
| GET | `/api/v1/resources/{id}` | getResource | Student | RES1-3 CHK7 |
| GET | `/api/v1/resources/{id}/related` | relatedResources | Student | RES7 PER4 |
| POST | `/api/v1/resources/{id}/files/{fileId}/download-url` | downloadURL | Student | RES2-3 CHK7 |
| GET | `/api/v1/me/bookmarks` | listBookmarks | Student | RES4 PER4 |
| PUT | `/api/v1/resources/{id}/bookmark` | addBookmark | Student | RES4 |
| DELETE | `/api/v1/resources/{id}/bookmark` | removeBookmark | Student | RES4 |
| PUT | `/api/v1/resources/{id}/helpful` | addHelpful | Student | RES5 |
| DELETE | `/api/v1/resources/{id}/helpful` | removeHelpful | Student | RES5 |
| POST | `/api/v1/resources/{id}/reports` | reportResource | Student | RES6 MOD5 |
| GET | `/api/v1/search` | search | Student | SRCH1-9 PER1 PER4 |
| GET | `/api/v1/search/suggestions` | suggestions | Student | SRCH7 |
| GET | `/api/v1/me/notifications` | notifications | Student | NOTF1-5 |
| GET | `/api/v1/me/notifications/unread-count` | unreadCount | Student | NOTF5 |
| POST | `/api/v1/me/notifications/{id}/read` | readNotification | Student | NOTF5 |
| POST | `/api/v1/me/notifications/read-all` | readAllNotifications | Student | NOTF5 |
| GET | `/api/v1/me/notification-preferences` | getPreferences | Student | NOTF6 |
| PUT | `/api/v1/me/notification-preferences` | putPreferences | Student | NOTF6 |
| GET | `/api/v1/me/course-follows` | listFollows | Student | NOTF4 |
| PUT | `/api/v1/courses/{id}/follow` | follow | Student | NOTF4 |
| DELETE | `/api/v1/courses/{id}/follow` | unfollow | Student | NOTF4 |
| GET | `/api/v1/moderation/queue` | moderationQueue | Reviewer | MOD1-2 MOD7 |
| GET | `/api/v1/moderation/reports` | listReports | Reviewer | MOD5 RES6 |
| POST | `/api/v1/moderation/reports/{resourceId}/dismiss` | dismissReports | Reviewer | MOD5 MOD6 |
| GET | `/api/v1/moderation/flagged-accounts` | flaggedAccounts | Reviewer | MOD5 MOD6 |
| POST | `/api/v1/moderation/flagged-accounts/{id}/suspension-requests` | requestSuspension | Reviewer | MOD5 ADM2 |
| GET | `/api/v1/moderation/resources/{id}` | moderationDetail | Reviewer | MOD1-7 CHK3-7 |
| POST | `/api/v1/moderation/resources/{id}/files/{fileId}/preview-url` | moderationPreview | Reviewer | MOD3 RES2 CHK7 |
| POST | `/api/v1/moderation/resources/{id}/review` | reviewResource | Reviewer | MOD3-7 ADM4 |
| GET | `/api/v1/moderation/resources/{id}/history` | resourceHistory | Reviewer | MOD6 ADM4 |
| GET | `/api/v1/admin/moderation/escalated` | escalated | Admin | MOD7 |
| GET | `/api/v1/admin/resources/hidden` | hiddenResources | Admin | ADM3 MOD5 |
| GET | `/api/v1/admin/no-result-queries` | noResultQueries | Admin | ADM5 SRCH9 |
| DELETE | `/api/v1/admin/resources/{id}` | removeResource | Admin | ADM3 MOD5 ADM4 |
| POST | `/api/v1/admin/campuses` | createAdminCampus | Admin | CAT1 ADM1 ADM4 |
| PATCH | `/api/v1/admin/campuses/{id}` | updateAdminCampus | Admin | CAT1 ADM1 ADM4 |
| POST | `/api/v1/admin/schools` | createAdminSchool | Admin | CAT1 ADM1 ADM4 |
| PATCH | `/api/v1/admin/schools/{id}` | updateAdminSchool | Admin | CAT1 ADM1 ADM4 |
| POST | `/api/v1/admin/programmes` | createAdminProgramme | Admin | CAT1-2 ADM1 ADM4 |
| PATCH | `/api/v1/admin/programmes/{id}` | updateAdminProgramme | Admin | CAT1-2 ADM1 ADM4 |
| POST | `/api/v1/admin/courses` | createAdminCourse | Admin | CAT2 CAT6 ADM1 ADM4 |
| PATCH | `/api/v1/admin/courses/{id}` | updateAdminCourse | Admin | CAT2 CAT6 ADM1 ADM4 |
| POST | `/api/v1/admin/instructors` | createAdminInstructor | Admin | CAT3 ADM1 ADM4 |
| PATCH | `/api/v1/admin/instructors/{id}` | updateAdminInstructor | Admin | CAT3 ADM1 ADM4 |
| POST | `/api/v1/admin/resource-types` | createAdminResourceType | Admin | ADM1 UPL1 ADM4 |
| PATCH | `/api/v1/admin/resource-types/{id}` | updateAdminResourceType | Admin | ADM1 UPL1 ADM4 |
| POST | `/api/v1/admin/domains` | createAdminAllowedDomain | Admin | AUTH1 ADM1 ADM4 |
| PATCH | `/api/v1/admin/domains/{id}` | updateAdminAllowedDomain | Admin | AUTH1 ADM1 ADM4 |
| POST | `/api/v1/admin/tags` | createAdminTag | Admin | UPL1 ADM1 ADM4 |
| PATCH | `/api/v1/admin/tags/{id}` | updateAdminTag | Admin | UPL1 ADM1 ADM4 |
| GET | `/api/v1/admin/domains` | adminDomains | Admin | AUTH1 ADM1 |
| GET | `/api/v1/admin/settings` | listSettings | Admin | ADM4 |
| PATCH | `/api/v1/admin/settings/{key}` | patchSetting | Admin | ADM4 |
| PATCH | `/api/v1/admin/terms/{id}` | updateTerm | Admin | CAT3 ADM1 ADM4 |
| PATCH | `/api/v1/admin/offerings/{id}` | updateOffering | Admin | CAT3 ADM1 ADM4 |
| POST | `/api/v1/admin/terms` | createTerm | Admin | CAT3 ADM1 ADM4 |
| POST | `/api/v1/admin/offerings` | createOffering | Admin | CAT3 ADM1 ADM4 |
| POST | `/api/v1/admin/offerings/merge` | mergeOfferings | Admin | CAT3 ADM1 ADM4 |
| POST | `/api/v1/admin/courses/{id}/programmes` | linkCoursesProgrammes | Admin | CAT2-3 CAT6 ADM1 ADM4 |
| DELETE | `/api/v1/admin/courses/{id}/programmes/{programmeId}` | unlinkCoursesProgrammes | Admin | CAT2-3 CAT6 ADM1 ADM4 |
| POST | `/api/v1/admin/courses/{id}/aliases` | linkCoursesAliases | Admin | CAT2-3 CAT6 ADM1 ADM4 |
| DELETE | `/api/v1/admin/courses/{id}/aliases/{aliasId}` | unlinkCoursesAliases | Admin | CAT2-3 CAT6 ADM1 ADM4 |
| POST | `/api/v1/admin/instructors/{id}/schools` | linkInstructorsSchools | Admin | CAT2-3 CAT6 ADM1 ADM4 |
| DELETE | `/api/v1/admin/instructors/{id}/schools/{schoolId}` | unlinkInstructorsSchools | Admin | CAT2-3 CAT6 ADM1 ADM4 |
| GET | `/api/v1/admin/users` | adminUsers | Admin | ADM2 SEC7 |
| POST | `/api/v1/admin/users/{id}/roles` | grantRole | Admin | AUTH5 ADM2 ADM4 |
| DELETE | `/api/v1/admin/users/{id}/roles/{role}` | revokeRole | Admin | AUTH5 ADM2 ADM4 |
| GET | `/api/v1/admin/roles` | listRoles | Admin | AUTH5 ADM2 ADM4 |
| POST | `/api/v1/admin/roles` | createRole | Admin | AUTH5 ADM2 ADM4 |
| PATCH | `/api/v1/admin/roles/{code}` | updateRole | Admin | AUTH5 ADM2 ADM4 |
| DELETE | `/api/v1/admin/roles/{code}` | deleteRole | Admin | AUTH5 ADM2 ADM4 |
| GET | `/api/v1/admin/roles/{code}/users` | roleUsers | Admin | AUTH5 ADM2 ADM4 |
| PUT | `/api/v1/admin/users/{id}/moderator-scopes` | replaceScopes | Admin | MOD1 ADM2 ADM4 |
| POST | `/api/v1/admin/users/{id}/suspend` | suspendUser | Admin | ADM2 ADM4 SEC3 |
| POST | `/api/v1/admin/users/{id}/unsuspend` | unsuspendUser | Admin | ADM2 ADM4 SEC3 |
| GET | `/api/v1/admin/support-requests` | adminSupport | Admin | PROF5 ADM2 |
| POST | `/api/v1/admin/support-requests/{id}/review` | reviewSupport | Admin | PROF5 ADM2 ADM4 |
| GET | `/api/v1/admin/suspension-requests` | listSuspensionRequests | Admin | ADM2 |
| POST | `/api/v1/admin/suspension-requests/{id}/review` | reviewSuspension | Admin | ADM2 ADM4 SEC3 |
| GET | `/api/v1/admin/audit-logs` | auditLogs | Admin | ADM4 |
| GET | `/api/v1/admin/stats` | stats | Admin | ADM5 |
| GET | `/api/v1/healthz` | healthz | Public | REL1 |
| GET | `/api/v1/readyz` | readyz | Internal | REL1 |
| GET | `/api/v1/openapi.json` | openapi | Public | MNT1-3 |
| GET | `/api/v1/docs` | swagger | Public | MNT1-3 |
| GET | `/api/docs` | Swagger alias | Public | MNT1-3 |
