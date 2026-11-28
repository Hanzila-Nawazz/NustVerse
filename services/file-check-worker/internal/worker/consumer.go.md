# `file-check-worker/internal/worker/consumer.go`

**Purpose**: The core NATS JetStream consumer loop. Receives `upload.submitted` messages and orchestrates the full check pipeline.

## Processing pipeline per message
1. Unmarshal `UploadSubmittedPayload` from message data.
2. Update check job state to `"Processing"` in DB.
3. For each `storage_key` in payload:
   a. Download object from MinIO `quarantine` bucket to a temp file.
   b. `checker.DetectMIMEType(tmpFile)` — magic byte validation (CHK1).
   c. `checker.HashSHA256(tmpFile)` — compute hash (CHK4).
   d. `checker.CheckDuplicate(ctx, hash)` — query `duplicate_claims` table (CHK4).
   e. `clamav.Scan(tmpFile)` — ClamAV scan (CHK3).
   f. If infected: `minio.DeleteFromQuarantine(key)`, update job → `"Rejected"`, notify. Done.
   g. `extractor.ExtractText(tmpFile, mimeType)` — first 50 pages (CHK5).
   h. `minio.MoveToResources(quarantineKey, resourceKey)` — promote file (CHK2).
4. If all files pass: update resource state to `"Pending Review"` and trigger search document update.
5. `msg.Ack()` → remove from JetStream queue.
6. On any step failure: `msg.Nak()` for retry; after 3 retries mark `"Check failed"`.

## Notes
- `time.Limit`: entire pipeline must complete within 2 minutes (CHK6). A context deadline of 110 s is set before step 3.
- Temp files are written to `/tmp` and deferred-deleted regardless of success or failure.
