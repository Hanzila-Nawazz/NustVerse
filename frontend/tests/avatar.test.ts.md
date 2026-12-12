# `frontend/tests/avatar.test.ts`

Unit tests for profile avatars with storage mocked. They cover input validation (type, size, strict keys), magic-byte detection (JPEG, PNG and WebP accepted; SVG, text, PDF, GIF, other RIFF and truncated data rejected), upload-key ownership, the upload-URL operation, the set flow (copy, avatar-copy sniff, database update, source and previous-object cleanup), cleanup of the avatar copy on every failure before commit, idempotent removal, and `avatar_url` as null or a signed URL of at most 300 seconds in own and public profiles.
