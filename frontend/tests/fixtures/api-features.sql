GRANT USAGE ON SCHEMA extensions TO api_fixture;
-- Additional synthetic actors, only in the disposable API test database.
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
('44444444-4444-4444-8444-444444444444','fourth@example.test',now()),
('55555555-5555-4555-8555-555555555555','fifth@example.test',now());
INSERT INTO public.profiles(id,display_name,programme_id,admission_year) VALUES
('44444444-4444-4444-8444-444444444444','Synthetic fourth','11111111-1111-4111-8111-111111111111',2026),
('55555555-5555-4555-8555-555555555555','Synthetic fifth','11111111-1111-4111-8111-111111111111',2026);
