-- PostgreSQL locking SELECT needs UPDATE on at least one column, even for FOR SHARE.
-- Catalogue term resolution locks the immutable choice while the admin decision commits.
-- Storage promotion records the physical clean container, keeping later deletion accurate.
BEGIN;
GRANT UPDATE (year) ON public.terms TO nustverse_api;
GRANT UPDATE (storage_container) ON public.resource_files TO nustverse_scanner;
COMMIT;
