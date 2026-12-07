# Content check migration

Add revision-level results, the restricted worker role and durable content jobs. Register two thresholds and the hold action in app_settings. Queue after successful file verification, fence claims with attempt/lease, and record scores together with the transition to pending_review. Keep private until publication. Run published title/description edits through the same gate; tags-only edits keep publication. Exhausted checks preserve files and move to check_failed.
