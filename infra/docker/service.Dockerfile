FROM golang:1.24.13-alpine3.23 AS build
ARG SERVICE
ARG VERSION=dev
ENV CGO_ENABLED=0 GOWORK=off GOMAXPROCS=2 GOPROXY=https://proxy.golang.org
WORKDIR /src
COPY pkg/go.mod pkg/go.sum ./pkg/
COPY file-check-worker/go.mod file-check-worker/go.sum ./file-check-worker/
COPY notification-worker/go.mod notification-worker/go.sum ./notification-worker/
RUN case "$SERVICE" in file-check-worker|notification-worker) ;; *) exit 1 ;; esac
WORKDIR /src/${SERVICE}
RUN go mod download
COPY pkg /src/pkg
COPY ${SERVICE} /src/${SERVICE}
RUN go build -p 1 -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/worker ./cmd/worker

FROM alpine:3.23.3
RUN apk add --no-cache ca-certificates tzdata && addgroup -S -g 10001 worker && adduser -S -D -H -u 10001 -G worker worker
WORKDIR /app
COPY --from=build --chown=10001:10001 /out/worker ./worker
USER 10001:10001
ENV HEALTH_ADDR=:8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 CMD ["/app/worker", "--healthcheck"]
ENTRYPOINT ["/app/worker"]
