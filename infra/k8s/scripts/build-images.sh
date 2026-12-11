#!/bin/sh
set -eu
prefix=${NV_IMAGE_PREFIX:-nustverse}
tag=${NV_IMAGE_TAG:-local}
push=${NV_PUSH_IMAGES:-false}
root=$(CDPATH='' cd -- "$(dirname -- "$0")/../../.." && pwd)
cd "$root"

build() {
  image="$prefix/$1:$tag"
  shift
  docker build --tag "$image" "$@" || {
    docker image prune -f
    exit 1
  }
  docker image prune -f
  if [ "$push" = true ]; then
    docker push "$image"
    docker image rm "$image"
  fi
}
build next-api -f infra/docker/frontend.Dockerfile .
for worker in file-check-worker notification-worker; do
  build "$worker" --build-arg "SERVICE=$worker" -f infra/docker/service.Dockerfile services
done
build content-check-worker --target production services/content-check-worker
build kong-config -f infra/docker/kong-config.Dockerfile infra
build minio-init -f infra/docker/minio-init.Dockerfile infra
build web --build-arg "NEXT_PUBLIC_API_BASE_URL=https://${NV_API_HOST:-api.nustverse.tech}/api/v1" web
