-- Custom roles: administrators define extra roles with per-module permissions.
-- Additive and idempotent. The three system roles keep their codes and behaviour;
-- the API applies module checks only to actors whose power comes from a custom role.
BEGIN;

ALTER TABLE public.roles
    ADD COLUMN IF NOT EXISTS name text,
    ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.roles SET name = initcap(code) WHERE name IS NULL;
UPDATE public.roles SET is_system = true
WHERE code IN ('student', 'moderator', 'administrator') AND NOT is_system;
ALTER TABLE public.roles ALTER COLUMN name SET NOT NULL;

-- The original CHECK allowed only the three system codes. Custom codes are lowercase slugs.
ALTER TABLE public.roles
    DROP CONSTRAINT IF EXISTS roles_code_check,
    DROP CONSTRAINT IF EXISTS roles_code_format,
    DROP CONSTRAINT IF EXISTS roles_name_length,
    DROP CONSTRAINT IF EXISTS roles_description_length;
ALTER TABLE public.roles
    ADD CONSTRAINT roles_code_format CHECK (code ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$' AND length(code) <= 40),
    ADD CONSTRAINT roles_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 60),
    ADD CONSTRAINT roles_description_length CHECK (length(description) <= 300);

DROP TRIGGER IF EXISTS roles_touch ON public.roles;
CREATE TRIGGER roles_touch BEFORE UPDATE ON public.roles
FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at();

-- Renaming a code is not offered by the API, but follow-on rows stay consistent if it happens.
ALTER TABLE public.user_roles DROP CONSTRAINT IF EXISTS user_roles_role_code_fkey;
ALTER TABLE public.user_roles ADD CONSTRAINT user_roles_role_code_fkey
    FOREIGN KEY (role_code) REFERENCES public.roles(code) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS public.role_permissions (
    role_code text NOT NULL REFERENCES public.roles(code) ON DELETE CASCADE ON UPDATE CASCADE,
    module text NOT NULL CHECK (module IN ('browse', 'upload', 'review', 'catalogue', 'users', 'settings')),
    can_view boolean NOT NULL DEFAULT false,
    can_edit boolean NOT NULL DEFAULT false,
    can_remove boolean NOT NULL DEFAULT false,
    PRIMARY KEY (role_code, module)
);

-- System rows describe today's fixed behaviour. The API does not read them for system roles.
-- Browse edit and remove cover bookmarks, helpful votes, reports and course follows.
INSERT INTO public.role_permissions(role_code, module, can_view, can_edit, can_remove) VALUES
    ('student', 'browse', true, true, true),
    ('student', 'upload', true, true, true),
    ('moderator', 'browse', true, true, true),
    ('moderator', 'upload', true, true, true),
    ('moderator', 'review', true, true, false),
    ('administrator', 'browse', true, true, true),
    ('administrator', 'upload', true, true, true),
    ('administrator', 'review', true, true, true),
    ('administrator', 'catalogue', true, true, true),
    ('administrator', 'users', true, true, true),
    ('administrator', 'settings', true, true, true)
ON CONFLICT (role_code, module) DO UPDATE
SET can_view = EXCLUDED.can_view, can_edit = EXCLUDED.can_edit, can_remove = EXCLUDED.can_remove;

-- Moderator scopes may belong to the built-in moderator role or to a custom role with review
-- view or edit. role_code names the holding role; the existing (user_id, role_code) foreign key
-- to user_roles still removes scopes when that role is revoked.
ALTER TABLE public.moderator_scopes DROP CONSTRAINT IF EXISTS moderator_scopes_role_code_check;
CREATE OR REPLACE FUNCTION app_private.check_scope_role() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF NEW.role_code <> 'moderator' AND NOT EXISTS (
        SELECT 1 FROM public.roles c JOIN public.role_permissions p ON p.role_code = c.code
        WHERE c.code = NEW.role_code AND NOT c.is_system AND p.module = 'review' AND (p.can_view OR p.can_edit)) THEN
        RAISE EXCEPTION 'Scope role must be moderator or a custom role with review access'
            USING ERRCODE = '23514', CONSTRAINT = 'moderator_scopes_review_role';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS moderator_scopes_review_role ON public.moderator_scopes;
CREATE TRIGGER moderator_scopes_review_role BEFORE INSERT OR UPDATE ON public.moderator_scopes
FOR EACH ROW EXECUTE FUNCTION app_private.check_scope_role();

-- Same signature and parameter names as the original helper; every caller keeps working.
-- A custom role with review access counts as moderator. A custom role with any catalogue,
-- users or settings access counts as administrator; the API narrows it per module and action.
CREATE OR REPLACE FUNCTION app_private.has_role(user_id uuid, role_code text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT app_private.is_active_student($1) AND (
        EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = $1 AND r.role_code = $2)
        OR ($2 IN ('moderator', 'administrator') AND EXISTS (
            SELECT 1 FROM public.user_roles r
            JOIN public.roles c ON c.code = r.role_code AND NOT c.is_system
            JOIN public.role_permissions p ON p.role_code = r.role_code
            WHERE r.user_id = $1
              AND (p.can_view OR p.can_edit OR p.can_remove)
              AND CASE $2
                    WHEN 'moderator' THEN p.module = 'review' AND (p.can_view OR p.can_edit)
                    ELSE p.module IN ('catalogue', 'users', 'settings')
                  END))
    );
$$;

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.role_permissions FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.roles TO nustverse_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.role_permissions TO nustverse_api;
GRANT SELECT ON public.roles, public.role_permissions TO nustverse_notification;
DROP POLICY IF EXISTS nustverse_api ON public.role_permissions;
CREATE POLICY nustverse_api ON public.role_permissions TO nustverse_api USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS nustverse_notification ON public.role_permissions;
CREATE POLICY nustverse_notification ON public.role_permissions FOR SELECT TO nustverse_notification USING (true);
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'roles' AND policyname = 'nustverse_notification') THEN
        CREATE POLICY nustverse_notification ON public.roles FOR SELECT TO nustverse_notification USING (true);
    END IF;
END $$;
REVOKE ALL ON FUNCTION app_private.has_role(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.has_role(uuid, text) TO nustverse_api;
REVOKE ALL ON FUNCTION app_private.check_scope_role() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.check_scope_role() TO nustverse_api;

COMMENT ON TABLE public.role_permissions IS 'Per-module view, edit and remove flags. Enforced by the API only for custom (non-system) roles.';
COMMIT;
