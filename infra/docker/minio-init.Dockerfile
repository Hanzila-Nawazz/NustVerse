# Official mc source, pinned to the release commit through the Go module registry.
# Public upstream mc container repositories no longer serve this release anonymously.
FROM golang:1.24.13-alpine3.23 AS build
ENV CGO_ENABLED=0 GOMAXPROCS=2 GOPROXY=https://proxy.golang.org
RUN go install -p 1 -trimpath -ldflags='-s -w' github.com/minio/mc@v0.0.0-20250813083541-7394ce0dd2a8 && rm -rf /root/.cache/go-build /go/pkg/mod
FROM alpine:3.23.3
RUN apk add --no-cache ca-certificates
COPY --from=build /go/bin/mc /usr/local/bin/mc
COPY minio/init.sh /usr/local/bin/minio-bootstrap
ENTRYPOINT ["mc"]
