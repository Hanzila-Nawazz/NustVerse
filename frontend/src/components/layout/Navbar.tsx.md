# `frontend/src/components/layout/Navbar.tsx`

**Purpose**: Top navigation bar visible on all authenticated pages.

## Contents
- **Left**: NustVerse logo/wordmark.
- **Centre**: Search bar shortcut (clicking focuses the search input or navigates to `/search`).
- **Right**: Notification bell (unread count badge), user avatar menu (profile link, moderator link if applicable, sign out).

## Notes
- Unread notification count fetched via `useQuery` on the resource-service endpoint `GET /api/notifications/unread-count`.
- Role-based items (moderator link, admin link) shown conditionally from the user's roles in auth context.
