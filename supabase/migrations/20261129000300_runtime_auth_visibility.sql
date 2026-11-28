-- Current GoTrue enables RLS on auth.users. Restricted column grants alone return
-- no identities; permit server-only reads of the already-granted three columns.
-- The scanner and ordinary Supabase application roles receive no access.
BEGIN;
CREATE POLICY nustverse_server_identity_read ON auth.users FOR SELECT
    TO nustverse_api, nustverse_notification USING (true);
COMMIT;
