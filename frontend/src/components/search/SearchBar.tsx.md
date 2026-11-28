# `frontend/src/components/search/SearchBar.tsx`

## Purpose
Accessible, debounced academic search bar with live typeahead course/instructor suggestions (`SRCH1`, `SRCH2`, `SRCH7`, `PER1`). Supports both standalone global navigation mode (embedded inside `AppShell.tsx`, navigating to `/search?q=...` or `/search?course_id=...` / `/search?instructor_id=...`) and controlled search-page mode (embedded inside `frontend/src/app/search/page.tsx`).

**Architectural & Contradiction Reconciliation**:
- Fixes four contradictions from the earlier thin stub:
  1. **Canonical DTO (`SearchSuggestion`, NOT `Suggestion`)**: Replaces deprecated `Suggestion { text: string }` (`frontend/src/lib/types/api.ts`) with **`SearchSuggestion`** from `frontend/src/lib/api/types.ts` (`{ kind: "course" | "instructor"; id: string; label: string }`), matching `GET /api/v1/search/suggestions` (`services/moderation-search/internal/handler/search.go`).
  2. **Works in both `AppShell` (`<SearchBar />`) and `search/page.tsx` controlled mode**: Earlier stub required `value`, `onChange`, `suggestions`, `onSuggestionSelect`, and `isLoading`, which broke `AppShell.tsx` embedding `<SearchBar />` with zero required props. Props are now cleanly optional: when omitted, `SearchBar` manages local input state, debounced `api.search.suggest` fetching with `AbortController`, and Next.js router navigation; when supplied (`onQuerySubmit`, `onSuggestionSelect`, `value`), parent controls submission and selection.
  3. **Query length & debounce alignment (`SRCH7`, `20261125000700`, `20261125000800`)**: Enforces `MIN_SUGGESTION_QUERY_LENGTH = 2`, `MAX_SEARCH_QUERY_LENGTH = 200` (matching `public.search_no_results` and `app_private.search_suggestions`), and `200ms` debounce with `AbortSignal` cancellation.
  4. **Replaces stale `useSearch` / `Suggestion` contract**: Integrates directly with `api.search.suggest` (`frontend/src/lib/api/client.ts`) or optional parent-provided `suggestions`.

## Imports
- `"use client"` directive at top of file.
- `import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react"`
- `import { useRouter } from "next/navigation"`
- `import { BookOpen, Loader2, Search, User, X } from "lucide-react"`
- `import { api } from "@/lib/api/client"`
- `import type { SearchSuggestion } from "@/lib/api/types"`

## Exports
```tsx
export const MIN_SUGGESTION_QUERY_LENGTH = 2;
export const MAX_SEARCH_QUERY_LENGTH = 200;
export const SUGGESTION_DEBOUNCE_MS = 200;

export interface SearchBarProps {
  /** Controlled input value (synced on /search); falls back to internal state when omitted. */
  value?: string;
  /** Initial value when running uncontrolled (e.g., inside AppShell). */
  defaultValue?: string;
  /** Called on every keystroke; optional when SearchBar manages local input. */
  onChange?: (q: string) => void;
  /** Called on form submit (Enter without active suggestion, or Search button). Defaults to router.push("/search?q=..."). */
  onQuerySubmit?: (q: string) => void;
  /** Optional parent-supplied suggestions (disables internal api.search.suggest fetch when defined). */
  suggestions?: SearchSuggestion[];
  /** Called when a user selects a suggestion. Defaults to navigating to /search?course_id=... or /search?instructor_id=... */
  onSuggestionSelect?: (suggestion: SearchSuggestion) => void;
  /** Optional external loading indicator when parent manages suggestions. */
  isLoading?: boolean;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  id?: string;
}

export function buildSuggestionHref(suggestion: SearchSuggestion): string;

export function SearchBar({
  value,
  defaultValue = "",
  onChange,
  onQuerySubmit,
  suggestions,
  onSuggestionSelect,
  isLoading,
  placeholder = "Search courses (e.g. CS 330), notes, or instructors...",
  className,
  autoFocus = false,
  id,
}: SearchBarProps): React.JSX.Element;
```

## Connections to Other Files
- Consumes `SearchSuggestion` from `frontend/src/lib/api/types.ts`.
- Calls `api.search.suggest(trimmed, { signal })` from `frontend/src/lib/api/client.ts` (delegating to `GET /api/v1/search/suggestions` in `services/moderation-search/internal/handler/search.go`) when `suggestions` prop is not overridden.
- Embedded in:
  - `frontend/src/components/layout/AppShell.tsx` (desktop header & mobile nav drawer via `<SearchBar />`).
  - `frontend/src/app/search/page.tsx` (controlled mode passing `value`, `onQuerySubmit`, and `onSuggestionSelect`).
- Navigates to `/search` (`frontend/src/app/search/page.tsx`) when running in standalone `AppShell` mode.

## Endpoints / Logic Owned
- **Controlled / Uncontrolled Input Synchronization**:
  - Uses `isControlled = value !== undefined`; reads `currentValue = isControlled ? value : internalValue`.
  - Input sets `maxLength={MAX_SEARCH_QUERY_LENGTH}` (`200`) and includes an accessible Clear (`X`) button when `currentValue.length > 0` that clears the query, resets `activeIndex = -1`, and focuses the input.
- **Debounced Typeahead Suggestions (`SRCH7`, `SRCH1`, `SRCH2`)**:
  - When `suggestions === undefined`:
    - Trims `currentValue`; if `trimmed.length < 2`, immediately clears `internalSuggestions = []` and aborts any pending timer/request without calling the API.
    - When `trimmed.length >= 2`, waits `200ms` (`SUGGESTION_DEBOUNCE_MS`), creates a fresh `AbortController`, and calls `api.search.suggest(trimmed, { signal })`.
    - Sets `internalSuggestions = res.items` and keeps the listbox open while input is focused.
- **Keyboard Navigation & WAI-ARIA Combobox**:
  - Input attributes: `role="combobox"`, `aria-autocomplete="list"`, `aria-expanded={showDropdown}`, `aria-controls={listboxId}`, `aria-activedescendant={activeOptionId}`.
  - `ArrowDown` / `ArrowUp`: cycle `activeIndex` through `[0 .. resolvedSuggestions.length - 1]` (or wrap from `-1`), opening the dropdown if closed.
  - `Enter`:
    - If `showDropdown && activeIndex >= 0 && resolvedSuggestions[activeIndex]`: prevents default form submit and invokes `handleSelectSuggestion(resolvedSuggestions[activeIndex])`.
    - Otherwise: submits form, closes dropdown, and invokes `onQuerySubmit(trimmed)` if provided, or `router.push(trimmed ? "/search?q=" + encodeURIComponent(trimmed) : "/search")`.
  - `Escape`: closes dropdown and resets `activeIndex = -1`.
  - Option click uses `onMouseDown={(e) => e.preventDefault()}` before `onClick` so input blur does not dismiss the menu prior to selection.
- **Suggestion Rendering & Navigation**:
  - Renders each `SearchSuggestion` with a visual icon (`<BookOpen />` + `"Course"` badge for `kind === "course"`; `<User />` + `"Instructor"` badge for `kind === "instructor"`) and `suggestion.label`.
  - `buildSuggestionHref(suggestion)`: returns `/search?course_id=${encodeURIComponent(suggestion.id)}` for `"course"` and `/search?instructor_id=${encodeURIComponent(suggestion.id)}` for `"instructor"`.
  - Displays a subtle footer hint (`"Press Enter to search all resources"`) whenever `showDropdown` is true and suggestions are rendered.

## DB Tables & Columns Touched
- None directly from browser; background typeahead invokes `GET /api/v1/search/suggestions` -> `app_private.search_suggestions(text, uuid)` (`20261125000800`), reading:
  - `public.courses` (`id`, `code`, `normalized_code`, `title`, `is_active`)
  - `public.course_aliases` (`course_id`, `alias`)
  - `public.instructors` (`id`, `name`, `is_active`)
  - `public.profiles` & `auth.users` (via `app_private.is_active_student`).

## Error Handling
- Silently ignores `AbortError` when rapid typing cancels a prior `api.search.suggest` request.
- Silently degrades on transient network/`429`/`5xx` typeahead errors (clears stale suggestions, stops loading spinner, and avoids blocking the user from pressing `Enter` to submit full search to `/search`).
- Never fires `GET /api/v1/search/suggestions` for blank or 1-character queries (`trimmed.length < 2`).

## Config / Env Vars
- None directly (uses `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/components/search/SearchBar.test.tsx` via Vitest + `@testing-library/react` with mocked `api.search.suggest` and `next/navigation`):
  - Typing `"c"` (`< 2` chars) does NOT call `api.search.suggest` after 250ms; typing `"cs"` calls `api.search.suggest("cs", { signal })` once after `200ms` debounce.
  - Rapid typing `"cs"` -> `"cs33"` cancels/aborts the first request cleanly.
  - `ArrowDown` + `Enter` invokes `onSuggestionSelect` with the highlighted `{ kind: "course", id, label }` (or calls `router.push("/search?course_id=...")` in uncontrolled mode).
  - Pressing `Enter` with no highlighted suggestion invokes `onQuerySubmit("CS 330")` (or `router.push("/search?q=CS%20330")`).
  - Displays `"Press Enter to search all resources"` hint while dropdown suggestions are open, and closes dropdown on `Escape`.
