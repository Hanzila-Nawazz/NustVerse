# Search match total

Recreates `app_private.search_resources` with one extra output column, `match_total bigint`, computed as `count(*) OVER ()` before `LIMIT`/`OFFSET`, so every returned row carries the number of resources matching the query and filters. Ranking, filters, sort order and page size are unchanged.

The return type changes, so the function is dropped and created again in one transaction, then `EXECUTE` is revoked from the default roles and granted to `nustverse_api` as before. Existing callers that select named columns (`resource_id`, `score`) keep working.

`GET /api/v1/search` uses the column to fill `pagination.total` and derives `has_more` from it, replacing the separate look-ahead query. A page past the end returns no rows; the API then reports `has_more: false` without a total.

Apply before deploying the API that reads `match_total`; the hosted database needs this migration too.
