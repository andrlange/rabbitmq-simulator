# syntax=docker/dockerfile:1
#
# Minimal, non-root, distroless image serving the static build with nginx.
# Base images are Chainguard images (near-zero known CVEs, rebuilt daily, signed,
# with SBOMs) pinned by multi-arch index digest. Renovate keeps the digests current.
# Alternative: Docker Hardened Images (dhi.io/node, dhi.io/nginx) after `docker login dhi.io`;
# pass them via --build-arg NODE_IMAGE=... --build-arg RUNTIME_IMAGE=...

ARG NODE_IMAGE=cgr.dev/chainguard/node:latest-dev@sha256:6343a57e738df25e8cba517b3683c9c1371e0d35e0df029b1570f0c5690b125b
ARG RUNTIME_IMAGE=cgr.dev/chainguard/nginx:latest@sha256:faf8c04a996ab78cbdb2a94afbf5ab8c7c3eeaba04a250bf6cd32ddcc4576af5

# ---- build stage --------------------------------------------------------------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY --chown=65532:65532 package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY --chown=65532:65532 . .
RUN npm run check && npm run build && find dist -name "*.map" -delete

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
USER 65532:65532
EXPOSE 8080
# Distroless image: no shell or curl inside, so no in-container health check.
# Orchestrators probe GET /healthz (returns 200 "ok").
HEALTHCHECK NONE
