#!/usr/bin/env bash
# Sequential build, lint and unit coverage gates. No running dependencies required.
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
for module in pkg file-check-worker notification-worker; do
 (
  cd "$repo_dir/services/$module"
  export GOWORK=off
  if [[ -n "$(gofmt -l .)" ]]; then
   echo "Go formatting failed in $module" >&2
   exit 1
  fi
  go mod verify
  go build ./...
  go vet ./...
  go test ./...
  profile=$(mktemp /tmp/nustverse-unit-XXXXXX.cover)
  trap 'rm -f "$profile"' EXIT
  go test -race -count=1 -coverprofile="$profile" ./...
  coverage=$(go tool cover -func="$profile" | awk '/^total:/ {gsub(/%/,"",$3); print $3}')
  echo "$module unit coverage: $coverage%"
  awk -v coverage="$coverage" 'BEGIN {exit !(coverage >= 60)}'
 )
done
