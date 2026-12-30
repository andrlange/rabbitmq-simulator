#!/bin/sh
# Builds the OCI image with SBOM and provenance attestations, then scans it.
#   IMAGE=ghcr.io/<owner>/rabbitmq-simulator sh scripts/container-build.sh
#   OCI_TAR=1 sh scripts/container-build.sh      # additionally writes an OCI image layout tarball
set -eu
IMAGE="${IMAGE:-rabbitmq-simulator}"
VERSION="$(node -p "require('./package.json').version")"
REVISION="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
CREATED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

set -- --build-arg VERSION="$VERSION" --build-arg REVISION="$REVISION" --build-arg CREATED="$CREATED" \
  --sbom=true --provenance=mode=max -t "$IMAGE:$VERSION" -t "$IMAGE:latest"

docker buildx build "$@" --load .

node scripts/container-check.mjs "$IMAGE:$VERSION"

if [ "${OCI_TAR:-0}" = "1" ]; then
  docker buildx build "$@" --output "type=oci,dest=rabbitmq-simulator-$VERSION.oci.tar" .
  echo "OCI layout written to rabbitmq-simulator-$VERSION.oci.tar"
fi

if command -v trivy >/dev/null 2>&1; then
  trivy image --exit-code 1 --severity LOW,MEDIUM,HIGH,CRITICAL --ignore-unfixed "$IMAGE:$VERSION"
else
  echo "trivy not installed: image was NOT scanned" >&2
fi
