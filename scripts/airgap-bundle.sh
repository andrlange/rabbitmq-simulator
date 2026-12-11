#!/bin/sh
# Builds an offline bundle: everything needed to run, scan and rebuild the simulator
# on a machine without network access. Run it on a connected machine with Docker.
#
#   npm run airgap:bundle                          # images for linux/amd64
#   PLATFORM=linux/arm64 npm run airgap:bundle     # images for linux/arm64
#
# Result: airgap/rabbitmq-simulator-<version>-<arch>.tar (see docs/airgap.md).
set -eu

PLATFORM="${PLATFORM:-linux/amd64}"
ARCH="${PLATFORM#linux/}"
VERSION="$(node -p "require('./package.json').version")"
REVISION="$(git rev-parse --short HEAD)"
CREATED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
NAME="rabbitmq-simulator-$VERSION-$ARCH"
OUT="airgap/$NAME"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

if [ -n "$(git status --porcelain)" ]; then
  echo "warning: uncommitted changes are not part of source.tar.gz (it holds commit $REVISION)" >&2
fi
if command -v sha256sum >/dev/null 2>&1; then SHA="sha256sum"; else SHA="shasum -a 256"; fi

rm -rf "$OUT" "airgap/$NAME.tar"
mkdir -p "$OUT/images"

echo "1/6 npm offline cache (linux x64 and arm64, plus this machine)"
cp package.json package-lock.json .npmrc "$WORK/"
for target in "--os=linux --cpu=x64 --libc=glibc" "--os=linux --cpu=arm64 --libc=glibc" ""; do
  # Native tools (TypeScript 7, oxlint, rolldown) ship one package per platform.
  # shellcheck disable=SC2086
  (cd "$WORK" && rm -rf node_modules && npm ci $target --cache "$WORK/npm-cache" --ignore-scripts --no-audit --no-fund --loglevel=error)
done
tar -C "$WORK" -czf "$OUT/npm-cache.tar.gz" npm-cache

echo "2/6 single-file build"
npm run build:single >/dev/null
cp dist-single/index.html "$OUT/rabbitmq-simulator.html"

echo "3/6 source of commit $REVISION"
git archive --format=tar.gz --prefix="rabbitmq-simulator-$VERSION/" -o "$OUT/source.tar.gz" HEAD

echo "4/6 base images for $PLATFORM"
NODE_IMAGE="$(sed -n 's/^ARG NODE_IMAGE=//p' Dockerfile)"
RUNTIME_IMAGE="$(sed -n 's/^ARG RUNTIME_IMAGE=//p' Dockerfile)"
for img in "$NODE_IMAGE" "$RUNTIME_IMAGE"; do
  repo="${img%%@*}"; repo="${repo%:*}"
  docker pull --quiet --platform "$PLATFORM" "$img" >/dev/null
  # Save under the Dockerfile's tag, pointing at the pinned digest, so that after
  # `docker load` the reference name:tag@digest resolves without a registry.
  docker tag "$repo@${img##*@}" "${img%@*}"
done
docker save -o "$OUT/images/base-images.tar" "${NODE_IMAGE%@*}" "${RUNTIME_IMAGE%@*}"
chmod 644 "$OUT/images/base-images.tar"

echo "5/6 application image rabbitmq-simulator:$VERSION ($PLATFORM)"
docker buildx build --platform "$PLATFORM" \
  --build-arg VERSION="$VERSION" --build-arg REVISION="$REVISION" --build-arg CREATED="$CREATED" \
  -t "rabbitmq-simulator:$VERSION" --output "type=docker,dest=$OUT/images/rabbitmq-simulator.tar" .
if command -v trivy >/dev/null 2>&1; then
  trivy image --quiet --input "$OUT/images/rabbitmq-simulator.tar" --format cyclonedx -o "$OUT/sbom.cdx.json"
  trivy image --quiet --input "$OUT/images/rabbitmq-simulator.tar" --exit-code 1 --severity LOW,MEDIUM,HIGH,CRITICAL --ignore-unfixed
else
  echo "trivy not installed: image was NOT scanned and no SBOM was written" >&2
fi

echo "6/6 notes and checksums"
sed -e "s/<version>/$VERSION/g" -e "s/<arch>/$ARCH/g" -e "s/<revision>/$REVISION/g" docs/airgap.md > "$OUT/README.md"
cp LICENSE NOTICE "$OUT/"
(cd "$OUT" && find . -type f ! -name SHA256SUMS | sort | sed 's|^\./||' | while read -r f; do $SHA "$f"; done > SHA256SUMS)
tar -C airgap -cf "airgap/$NAME.tar" "$NAME"
rm -rf "$OUT"
echo "done: airgap/$NAME.tar ($(du -h "airgap/$NAME.tar" | cut -f1))"
