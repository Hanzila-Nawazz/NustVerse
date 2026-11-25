-- Insert immediately before migration 009 on a disposable test database.
INSERT INTO auth.users(id, email) VALUES
    ('90000000-0000-0000-0000-000000000001', 'legacy-student@example.test'),
    ('90000000-0000-0000-0000-000000000002', 'legacy-reviewer@example.test');
INSERT INTO public.profiles(id, display_name) VALUES
    ('90000000-0000-0000-0000-000000000001', 'Legacy student'),
    ('90000000-0000-0000-0000-000000000002', 'Legacy reviewer');
INSERT INTO public.batch_change_requests(id, user_id, requested_year, reason, status, reviewed_by, reviewed_at, review_reason)
VALUES
    ('91000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', 2025,
        'Synthetic pending request', 'pending', NULL, NULL, NULL),
    ('91000000-0000-0000-0000-000000000002', '90000000-0000-0000-0000-000000000001', 2024,
        'Synthetic reviewed request', 'approved', '90000000-0000-0000-0000-000000000002',
        '2026-11-01T12:00:00Z', 'Synthetic approval');
INSERT INTO public.audit_log(actor_id, entity_type, entity_id, action, reason)
VALUES ('90000000-0000-0000-0000-000000000002', 'batch_change_request',
    '91000000-0000-0000-0000-000000000002', 'approved', 'Synthetic approval');
