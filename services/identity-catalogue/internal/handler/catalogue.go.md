# `identity-catalogue/internal/handler/catalogue.go`

**Purpose**: HTTP handlers for browsing the academic catalogue and admin catalogue management.

## Endpoints handled

| Method | Path | Auth | Role | Description |
|---|---|---|---|---|
| `GET` | `/catalogue/campuses` | Required | Any | List campuses |
| `GET` | `/catalogue/schools` | Required | Any | List schools for a campus (`?campus_id=`) |
| `GET` | `/catalogue/programmes` | Required | Any | List programmes for a school (`?school_id=`) |
| `GET` | `/catalogue/courses` | Required | Any | List courses for a programme (`?programme_id=`) |
| `GET` | `/catalogue/offerings` | Required | Any | List offerings for a course (`?course_id=`) |
| `GET` | `/catalogue/offerings/:id` | Required | Any | Get single offering |
| `GET` | `/catalogue/terms` | Required | Any | List all terms |
| `GET` | `/catalogue/instructors` | Required | Any | List instructors by school (`?school_id=`) |
| `GET` | `/catalogue/resource-types` | Required | Any | List active resource types |
| `POST` | `/admin/catalogue/campuses` | Required | Admin | Create campus |
| `POST` | `/admin/catalogue/schools` | Required | Admin | Create school |
| `POST` | `/admin/catalogue/programmes` | Required | Admin | Create programme |
| `POST` | `/admin/catalogue/courses` | Required | Admin | Create course |
| `POST` | `/admin/catalogue/offerings` | Required | Admin | Create offering |
| `POST` | `/admin/catalogue/terms` | Required | Admin | Create term |
| `POST` | `/admin/catalogue/resource-types` | Required | Admin | Create resource type |
| `PATCH` | `/admin/catalogue/resource-types/:id` | Required | Admin | Activate/deactivate resource type |
