DO $$
BEGIN
    IF to_regclass('public.batch_change_requests') IS NOT NULL OR NOT EXISTS (
        SELECT FROM public.support_requests WHERE id = '91000000-0000-0000-0000-000000000001'
            AND category = 'batch_correction' AND status = 'pending' AND requested_year = 2025
            AND user_id = '90000000-0000-0000-0000-000000000001' AND reason = 'Synthetic pending request'
    ) OR NOT EXISTS (
        SELECT FROM public.support_requests WHERE id = '91000000-0000-0000-0000-000000000002'
            AND category = 'batch_correction' AND status = 'approved' AND requested_year = 2024
            AND reviewed_by = '90000000-0000-0000-0000-000000000002' AND reviewed_at = '2026-11-01T12:00:00Z'
            AND review_reason = 'Synthetic approval'
    ) OR NOT EXISTS (
        SELECT FROM public.audit_log WHERE entity_type = 'batch_change_request'
            AND entity_id = '91000000-0000-0000-0000-000000000002' AND action = 'approved'
    ) THEN
        RAISE EXCEPTION 'Legacy batch request or its review history was not preserved';
    END IF;
END;
$$;
SELECT 'PASS: pending and reviewed support requests survived schema upgrade';
