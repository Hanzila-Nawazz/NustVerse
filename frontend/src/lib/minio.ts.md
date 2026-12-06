# `frontend/src/lib/minio.ts`

## Exports and dependencies
Import server-only, minio, config and errors. Export createUpload(input:{key:string;byteSize:number;
contentType:string;expiresAt:Date}):Promise<PresignedPut>, headQuarantine(key):Promise<{size:number;
lastModified:Date;etag:string}>, signCleanGet(input:{key:string;originalName:string;format:FileFormat;
disposition:DownloadDisposition;expiresAt:Date}):Promise<string>, deleteObject(container,key):Promise<void>.
Private quarantine/clean buckets only. Separate internal and public signing endpoints, never rewrite signed
host/path after signing. Signed PUT exact Content-Length/Content-Type and expiry <=600s; ensure chosen SDK
supports extra signed headers (low-level presign support or a narrowly scoped adapter), never drop constraints.
Key generated server-side UUID namespace; reissuance uses a new key. Since PUT URLs can replay until expiry,
completion/submit must wait until expiry and verify HEAD size/LastModified before pinning database completion.
Set completed_at/upload_completed_at to trusted LastModified inside session window; boundary/server skew
validated. This deliberate <=10m upload wait avoids introducing version-ID columns absent from migrations.
No processing before URL expiry. Delete waits expiry too. Worker only consumes immutable completed objects.
Only clean, passed and authorized current revision can be signed for reads; authorizer lives in domain module.
GET <=300s, inline only pdf/jpg/png, escaped Content-Disposition filename, exact MIME/nosniff metadata;
no browser bucket listing or public policy. Treat missing object delete as success; other failures 503.
Never proxy file bytes through Next; link resources return URL text only, no fetch/SSRF or health crawler.
Tests: exact TTL/headers/content length, URL not rewritten, wrong lineage/storage state rejection,
replayed pre-expiry PUT cannot replace scanned bytes, expiry boundary, HEAD mismatch and partial deletes.

## API core phase clarification
The SDK PUT helper cannot sign the required exact headers, so createUpload uses a narrow SigV4 adapter signing content-length/content-type/host with a fixed public endpoint. Internal SDK HTTP requests have a five-second destruction deadline and retries disabled. Helpers do not mark files complete or check resource ownership; those belong to the implemented resource domain. Unit signing checks are not a claim of live MinIO replay/finalization acceptance.

## API features finalization correction
Expiry cannot prevent an already started PUT from finishing later. Export
pinQuarantine(source,destination,etag):Promise<void>: validate UUID keys and ETag, conditionally copy
inside quarantine using CopyConditions.setMatchETag, map precondition failure to 409 and other failures
to 503. Destination is deterministic and has no client PUT URL. Resource completion updates object_key
only after this copy succeeds. Keep original upload objects private for retries; resource/file removal
cleans both key forms. Production lifecycle must collect abandoned and late in-flight upload sources.
The live disposable MinIO test proves source overwrite after pinning cannot change pinned bytes.

## Runtime settings

The signing functions retain the existing maximum lifetimes as safety ceilings. Caller-selected expiry reflects the latest policy for newly issued URLs.
