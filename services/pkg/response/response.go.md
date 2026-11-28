# `pkg/response/response.go`

**Purpose**: Writes consistent JSON HTTP responses across all services. Every handler uses these helpers instead of encoding JSON manually.

## Response envelope

```json
// Success
{ "data": <any>, "meta": { "page": 1, "per_page": 20, "total": 134 } }

// Error
{ "error": { "code": "RESOURCE_NOT_FOUND", "message": "Resource not found." } }
```

## Exported functions

### `JSON(w http.ResponseWriter, status int, data any)`
Marshals `data` to JSON, sets `Content-Type: application/json`, and writes the status code.

### `Success(w http.ResponseWriter, data any)`
Calls `JSON(w, 200, envelope{"data": data})`.

### `Created(w http.ResponseWriter, data any)`
Calls `JSON(w, 201, envelope{"data": data})`.

### `Paginated(w http.ResponseWriter, data any, page, perPage, total int)`
Writes a 200 with both `data` and `meta` populated. Used for all list endpoints to satisfy PER4 (pagination) and PER1 (search pagination, 20/page).

### `NoContent(w http.ResponseWriter)`
Writes `204 No Content` with no body.

### `Error(w http.ResponseWriter, err error)`
- If `err` is `*errors.AppError`, uses its `.Status` and `.Code`/`.Message`.
- Otherwise treats it as `500 INTERNAL_ERROR`.
- Logs the `.Cause` via `zap` at ERROR level.
- Writes the JSON error envelope.

## Notes
- All responses are gzip-compressed at Kong level for JSON > 1 KB (PER4). Services do not need to gzip themselves.
