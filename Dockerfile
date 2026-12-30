# Needs BuildKit (Docker 23+). No `# syntax=` line on purpose: the built-in frontend
# supports everything used here, and an air-gapped build cannot pull a frontend image.
#
# Minimal, non-root, distroless image serving the static build with nginx.
# Base images are Chainguard images (near-zero known CVEs, rebuilt daily, signed,
# with SBOMs) pinned by multi-arch index digest. Renovate keeps the digests current.
# Alternative: Docker Hardened Images (dhi.io/node, dhi.io/nginx) after `docker login dhi.io`;
# pass them via --build-arg NODE_IMAGE=... --build-arg RUNTIME_IMAGE=...

ARG NODE_IMAGE=cgr.dev/chainguard/node:latest-dev@sha256:e8014aed480534a791f45851838cdf4ce39ddcf0e01b2b3b34ed6a442dc0e1af
ARG RUNTIME_IMAGE=cgr.dev/chainguard/nginx:latest@sha256:d3a7b97eb956c84b4818456e886afa019629f66b0dee9265ce5fd78c8fbec714

# ---- npm cache ------------------------------------------------------------------
# Empty by default: npm ci downloads from the registry. For an air-gapped build, pass a
# filled cache (from `npm run airgap:bundle`) and cut the network:
#   docker build --network=none --build-context npm-cache=./npm-cache .
FROM scratch AS npm-cache

# ---- build stage --------------------------------------------------------------
# The static build does not depend on the target platform: run it natively.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /app
COPY --chown=65532:65532 package.json package-lock.json .npmrc ./
# The bind mount is read-only and root-owned: copy it to a cache the build user can write.
RUN --mount=type=bind,from=npm-cache,target=/npm-cache \
    mkdir -p /tmp/npm-cache && cp -R /npm-cache/. /tmp/npm-cache/ && \
    npm ci --ignore-scripts --no-audit --no-fund --prefer-offline --cache /tmp/npm-cache && \
    rm -rf /tmp/npm-cache
COPY --chown=65532:65532 . .
# Two outputs: dist/ for nginx, and the self-contained single file for portals that embed
# the app under a sandbox CSP (opaque origin: module scripts and storage are unavailable).
RUN npm run check && npm run build && npx vite build --mode single && npm run check:builds && find dist -name "*.map" -delete

# ---- runtime stage ------------------------------------------------------------
FROM ${RUNTIME_IMAGE}
ARG VERSION=0.0.0
ARG REVISION=unknown
ARG CREATED=1970-01-01T00:00:00Z
LABEL org.opencontainers.image.title="RabbitMQ Simulator" \
      org.opencontainers.image.description="Browser-only RabbitMQ simulator for planning, testing and training. Not affiliated with Broadcom Inc." \
      org.opencontainers.image.source="https://github.com/andrlange/rabbitmq-simulator" \
      org.opencontainers.image.url="https://github.com/andrlange/rabbitmq-simulator" \
      org.opencontainers.image.documentation="https://github.com/andrlange/rabbitmq-simulator#readme" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}" \
      org.opencontainers.image.created="${CREATED}" \
      org.opencontainers.image.vendor="RabbitMQ Simulator contributors" \
      org.opencontainers.image.base.name="cgr.dev/chainguard/nginx"
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY deploy/security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
# Stable interface for portals (keep the path across versions): the self-contained single file
# with its licences, outside the web root. Extract with `docker create` + `docker cp` (see README).
COPY --from=build /app/dist-single/index.html /opt/rabbitmq-simulator/rabbitmq-simulator.html
COPY --from=build /app/dist/THIRD_PARTY_NOTICES.txt /app/LICENSE /app/NOTICE /opt/rabbitmq-simulator/
USER 65532:65532
EXPOSE 8080
# Distroless image: no shell or curl inside, so no in-container health check.
# Orchestrators probe GET /healthz (returns 200 "ok").
HEALTHCHECK NONE
