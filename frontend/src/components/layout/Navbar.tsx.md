# `frontend/src/components/layout/Navbar.tsx`

Reference-only extraction of the navigation already owned by AppShell.tsx.md.
Do not generate Navbar.tsx or mount duplicate navigation. AppShell owns the logo,
SearchBar, contribute link, account controls, sign-out and unread bell.
Unread count uses api.notifications.unreadCount() at
GET /api/v1/me/notifications/unread-count and returns {unread_count: number}.
Profile names/roles come from MyProfile, not session metadata. SearchBar props follow
its own blueprint. Preserve AppShell account guards and existing navigation test notes.
