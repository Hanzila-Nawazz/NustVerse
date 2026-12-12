# Administrator catalogue review

Replaces `app_private.review_catalogue_request` so a reviewer with `catalogue` edit permission (built-in administrators included) can approve or reject a request at either stage. Before this, a request whose programme had no appointed moderator stayed in `pending_moderator` and nobody could act on it.

Moderators keep the first stage for their programmes: send to an administrator, or reject. Sending a request on still needs a moderator appointment.

The migration only replaces the function, changes no data and is safe to run again. Apply it before deploying the API that lists first-stage requests for administrators; otherwise their decisions on those requests fail with a permission error.
