# `services/pkg/storage/minio.go`

## Exports and imports
Import minio-go/v7, credentials, config, context, io, errors. Export type MinIOClient,
NewMinIOClient(cfg config.StorageConfig)(*MinIOClient,error). Implement every storage.Client method;
return Provider()="minio", ContainerName maps logical kind to configured private container.
Use authenticated internal endpoint; no browser endpoint or presign methods. HEAD validates size and ETag,
OpenObject forces initial Stat to surface lazy SDK errors, returns closable stream. PromoteToClean uses
server-side CopyObject, validates target metadata before removing source, repeat-safe when source gone but
matching clean target exists. Never remove sole clean copy on a failed DB commit. DeleteObject missing success.
No public ACL, bucket creation or destructive lifecycle policy at runtime. Tests: mocked S3 transport plus
optional local MinIO for copy/retry/permissions, missing objects and secret redaction. No remote S3 calls.
