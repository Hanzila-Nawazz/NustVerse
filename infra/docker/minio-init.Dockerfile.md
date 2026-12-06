# MinIO bucket bootstrap image

Build the pinned MinIO client from the Go registry in a separate builder stage.
Copy the compiled client and the existing bootstrap script into Alpine with CA
certificates. Keep the client entry point for Compose. The Kubernetes Job runs the
bootstrap script as a non-root user instead.
