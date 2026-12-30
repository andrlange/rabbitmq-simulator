# RabbitMQ Simulator

<p align="center">
  <img src="assets/rmq-sim.png" width="50%" alt="The simulator in dark mode: a producer publishes to a quorum queue with a delivery limit; poison messages are dead-lettered through a fanout exchange into a parking-lot queue, while the event trace and the producer inspector are open.">
</p>

A visual simulator for RabbitMQ message flows that runs entirely in the browser.
Use it to plan topologies, test routing and failure handling, and train teams.
It covers queues and streams for every RabbitMQ minor version from 3.5 to 4.4.
There is no backend. You can open it as a single HTML file or run it as a container.

**Try it live: [rabbitmq-simulator.cfapps.cool](https://rabbitmq-simulator.cfapps.cool/)** ·
[Container image on Docker Hub](https://hub.docker.com/r/andrlange/rabbitmq-simulator)

For the real broker, see [rabbitmq.com](https://www.rabbitmq.com/) and the
[RabbitMQ documentation](https://www.rabbitmq.com/docs).

> **Not affiliated with Broadcom.** RabbitMQ is a trademark of Broadcom Inc. and/or
> its subsidiaries. This is an independent project that simulates RabbitMQ behaviour.
> It contains no RabbitMQ source code and is not endorsed or sponsored by Broadcom Inc.
> See [Trademarks](#trademarks).

## What's new

- **1.1.2** (2026-12-30): the learning path and the version guide as web pages in English and German,
  an introduction on the start page and an About dialog.
- **1.1.1** (2026-12-21): security update of the container image (glibc fixes in the nginx base image).
- **1.1.0** (2026-12-13): collapsible panels, a large event log window, an overview map and a zoom
  level display in the topology view.
- **1.0.0** (2026-12-11): first release with the whole planned scope; 1.0.1 and 1.0.2 improved hosting
  and search engine metadata.

All changes are in the [changelog](CHANGELOG.md).

## Features

Version 1.0 covers the whole planned scope:

- **Topology editor**: build producer → exchange → queue → consumer chains on a canvas
  (drag and drop, or keyboard) or in an equivalent list view, where bindings and every
  other connection can be created without the canvas; an inspector for every
  node, binding and message; undo/redo; automatic layout.
- **Live simulation** in a Web Worker: producers with constant, random (Poisson) or burst
  rates, consumers with prefetch, processing time and failure rate. Messages travel as
  capsules through the tubes, hop by hop; streams appear as a log band with offsets,
  segments, the retention boundary and consumer cursors; an event trace, queue metrics and a problems list
  (lint hints and version warnings) sit below the canvas.
- **Demo catalog**: 25 ready-made queueing scenarios (work queue, pub/sub, routing,
  topics, headers, retry with dead lettering, alternate exchange, overflow, priorities,
  TTL, prefetch, auto-ack, exchange-to-exchange, mandatory, consumer priority, single
  active consumer, poison messages, classic vs. quorum, quorum priorities, delayed retry,
  deferred messages, RPC with direct reply-to, temporary queues, transactions),
  5 streaming scenarios (replay, retention, super stream, Bloom filtering, SQL filtering), 9 protocol and plugin
  scenarios (consistent hash, delayed exchange, MQTT sensors, AMQP 1.0 outcomes, memory alarm,
  recent history, event exchange, shovel, federation) and 7 cluster scenarios (quorum failover, network
  partition, classic queue on a failed node, classic mirrored queue, stream replicas, disaster recovery
  site with a shovel, regional clusters with federation).
- **Policies and operator policies** by name pattern, priority and apply-to; the inspector
  shows the effective arguments of a queue or exchange and where each value comes from.
- **Info buttons**: every component and option has an (i) button with a short explanation.
- **Learning path**: ten chapters from "What is RabbitMQ?" to clusters (exchanges, delivery,
  reliability, quorum queues, streams, super streams, clusters, glossary) in all six languages,
  with diagrams that can be layered and animated (each with a text version), short quizzes,
  "open in the simulator" links to the demos, progress kept in the browser, and a
  presentation mode that turns every chapter into slides with speaker notes. The hosted build also has
  every chapter and the version guide as plain web pages in English and German (`/learn/`, `/versions/`).
- **Scenarios**: autosave in the browser (IndexedDB), named saves, import/export as JSON,
  import/export of RabbitMQ `definitions.json`, export as `rabbitmqadmin`/`rabbitmqctl` commands
  and policy JSON, and share links that carry the whole
  scenario in the URL fragment (nothing is sent to a server).
- **Simulation engine** (deterministic, fully tested): AMQP 0-9-1 routing with the
  direct, fanout, topic and headers exchanges, exchange-to-exchange bindings,
  alternate exchanges, CC/BCC, `mandatory` returns and publisher confirms.
  Classic queues support length limits with all overflow modes, message TTL and
  per-queue TTL, priorities, dead lettering with `x-death`, prefetch, ack/nack/reject
  and requeue. Quorum queues add delivery limits, poison-message handling, at-least-once
  dead lettering, two-level and 32-level priorities, delayed retry and delayed messages;
  consumers support priorities, single active consumer and consumer timeouts.
  Streams are append-only logs with chunks, segments and retention by size or age;
  consumers start at first, last, next, an offset or a timestamp, can filter by value,
  track offsets on the broker and use single active consumer; super streams partition
  by murmur3 hash or key. Client profiles for AMQP 0-9-1, AMQP 1.0, MQTT 3.1.1/5, STOMP and
  the stream protocol; consistent-hash, local-random, delayed-message and event exchanges;
  shovels and federation; memory and disk alarms, message size and vhost limits; message
  interceptors. All of these are gated by the selected RabbitMQ version.
- **Cluster simulation**: nodes with availability zones, stop/start/isolate/heal and scheduled
  failures, Mnesia partition handling (`ignore`, `pause_minority`, `autoheal`) and Khepri,
  quorum queue and stream leader elections with visible Raft terms, quorum loss, grow, shrink
  and rebalance, leader locators and AZ placement, classic mirrored queues (3.x) with
  synchronised and unsynchronised promotion, and clients that reconnect to another node.
- **Throughput mode**: the scenario as flows for capacity planning: rates, queue depths, waiting
  times (Little's law), credit flow throttling, overflow and TTL losses, consumer utilisation,
  stream lag, shovel and federation rates, memory and disk estimates, with a load factor
  ("what happens at ten times the traffic?") and a list of the model assumptions. Routing is
  probed against the real topology, so exchanges, bindings and partitions give exact fan-out.
  Stream producers can use sub-entry batching and compression here.
- **Streams view**: every stream and super stream partition as a log with offsets, segments,
  retention, consumer cursors, lag and offsets stored on the broker.
- **Exercises**: eight tasks (first delivery, topic routing, dead letters, backlog, overflow, poison
  messages, stream replay, failover) with goals the simulator checks live while you build and run;
  hints, progress kept with the learning path.
- **Time travel**: a time slider and "jump to this event" in the trace; the run is replayed with the
  same seed, including your own clicks, so every moment can be revisited.
- **Several clusters side by side**: further clusters with their own nodes, connected only by shovels
  and federation over a WAN you can cut; `definitions.json` per cluster.
- **App shell**: light, dark and system themes, six languages (EN, DE, ES, IT, FR, NL),
  version selector that shows what changes for the current scenario before switching,
  command palette (Ctrl/⌘+K), keyboard shortcut overview (`?`), multi-select (Ctrl/⌘-click,
  Shift-drag), responsive layout down to phones.
- **Version guide**: what is new in each version from 3.5 to 4.4.

Throughput, latency and memory figures are model values, not measurements of a real
broker.

See [CLAUDE.md](CLAUDE.md) for the full scope and the design rules.

The [design mock](mocks/index.html) shows the original design study.

## Run it

Requirements: Node.js 24.14 or newer (26 LTS recommended).

```sh
npm ci
npm run dev            # development server
```

### Offline, without any server

```sh
npm run build:single
open dist-single/index.html   # or double-click the file
```

`dist-single/index.html` is self-contained: scripts, styles, fonts, the simulation worker
and the third-party license texts are all embedded. Settings are stored in the browser.

### Container

```sh
npm run container:build        # builds rabbitmq-simulator:<version>, then scans it with Trivy
docker run --rm -p 8080:8080 --read-only --tmpfs /tmp \
  --cap-drop ALL --security-opt no-new-privileges rabbitmq-simulator:1.1.2
```

Then open <http://localhost:8080>. `/healthz` answers `ok` for probes.

For public hosting, nginx serves `robots.txt`, `sitemap.xml` and a canonical `Link` header per page, built
from the request's host, so the image needs no configuration per domain. Behind a TLS-terminating
proxy, send `X-Forwarded-Proto: https` so these URLs use `https`. Unknown paths return 404: the
app routes with the URL fragment and needs no fallback. `npm run container:check` tests all of this
against a built image. On another web server, replace `https://simulator.invalid` in `sitemap.xml` with your
own address.

The image is OCI-compliant. Build attaches an SBOM and SLSA provenance, and
`OCI_TAR=1 npm run container:build` also writes an OCI image layout tarball. The
runtime is a distroless Chainguard nginx image pinned by digest. It runs as a non-root
user (65532) on port 8080, works with a read-only root filesystem and sends strict
security headers (CSP with `connect-src 'none'`: the app makes no network requests).
Docker Hardened Images (`dhi.io/node`, `dhi.io/nginx`) work as drop-in alternatives
through `--build-arg NODE_IMAGE=…` and `--build-arg RUNTIME_IMAGE=…`.

### Embedding in a portal

Portals that serve the app themselves can take the self-contained single file from the
image. Its path is a stable interface and stays the same across versions:

| Path in the image | Contents |
|---|---|
| `/opt/rabbitmq-simulator/rabbitmq-simulator.html` | the whole app in one file |
| `/opt/rabbitmq-simulator/LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.txt` | licences to ship next to it |
| `/usr/share/nginx/html/` | the multi-file build nginx serves |

```sh
id=$(docker create andrlange/rabbitmq-simulator:<version>)
docker cp "$id:/opt/rabbitmq-simulator" ./rabbitmq-simulator && docker rm "$id"
```

Every `index.html` names its version in `<meta name="rabbitmq-simulator-version" content="…">`.
All paths are relative and routing uses the URL fragment, so the app runs under any
path prefix. The single file also runs under `Content-Security-Policy: sandbox allow-scripts`
(an opaque origin, tested in Chrome). The multi-file build does not, because browsers load
module scripts with CORS. In such a sandbox the browser offers no storage: scenarios,
settings and learning progress live in memory, and the app tells users to export what
they want to keep. Exports are downloads, which the sandbox blocks unless it includes
`allow-downloads`. Imports work either way.

### Air-gapped

The app never touches the network. To build and run it without internet access, create
an offline bundle on a connected machine:

```sh
npm run airgap:bundle                        # linux/amd64; PLATFORM=linux/arm64 for arm64
```

The bundle holds the single file, the container image, the pinned base images, an npm
cache for Linux x64/arm64, the source, an SBOM and checksums. Its README explains how
to run the image or rebuild it with `docker build --network=none`. See
[docs/airgap.md](docs/airgap.md).

## Development

| Command | What it does |
|---|---|
| `npm run dev` | Vite development server |
| `npm run check` | Type check (TypeScript 7), lint (oxlint, type-aware, no warnings allowed), tests (Vitest) |
| `npm run build` | Multi-file build in `dist/` (for the container) |
| `npm run build:single` | Single-file build in `dist-single/` |
| `npm run security` | `npm audit` and a Trivy filesystem scan |
| `npm run deps:update` | Update all dependencies to the newest release (3-day cooldown) |
| `npm run container:build` | Build and scan the container image |

```
src/engine/   simulation engine: pure TypeScript, no UI imports, deterministic
src/data/     release information for the version guide
src/i18n/     translations (all six locales must have the same keys; a test checks it)
src/ui/       React app shell and views
build/        build plugins (third-party license collection)
deploy/       nginx configuration for the container
docs/         research notes, e.g. RabbitMQ features per version
mocks/        clickable design mock (static HTML)
```

## Security

Dependencies always track the newest stable releases, pinned exactly, with a
three-day cooldown against compromised releases (security fixes skip the cooldown).
Install scripts are disabled. `npm audit` and Trivy run on every push and every night.
See [SECURITY.md](SECURITY.md) for the full policy and how to report a vulnerability.

## Licensing

The simulator is licensed under the [Apache License 2.0](LICENSE). See also [NOTICE](NOTICE).

### Third-party components shipped in builds

These are bundled into every build. Their full license texts ship with each build
(`THIRD_PARTY_NOTICES.txt`, or embedded in the single-file build), collected
automatically from the bundle by `build/licenses.ts`.

| Component | License |
|---|---|
| [React](https://react.dev), react-dom, scheduler | MIT |
| [i18next](https://www.i18next.com), react-i18next, html-parse-stringify | MIT |
| [Zustand](https://github.com/pmndrs/zustand) | MIT |
| [React Flow](https://reactflow.dev) (@xyflow/react, @xyflow/system), classcat, react-compiler-runtime | MIT |
| [d3](https://d3js.org) modules: d3-color, d3-dispatch, d3-drag, d3-interpolate, d3-selection, d3-timer, d3-transition, d3-zoom | ISC |
| d3-ease | BSD-3-Clause |
| [Dexie](https://dexie.org) | Apache-2.0 |
| [Atkinson Hyperlegible Next and Mono](https://www.brailleinstitute.org/freefont/) fonts, via [Fontsource](https://fontsource.org) | SIL Open Font License 1.1 |

### Container base image

The container image is built on [Chainguard](https://www.chainguard.dev) images
(`cgr.dev/chainguard/nginx`, build stage `cgr.dev/chainguard/node`). The runtime image
contains nginx (BSD-2-Clause) and Wolfi OS packages under their respective licenses.
The SBOM attached to every image lists each package and its license.

### Development tooling

Build and test tools (Vite, TypeScript, Vitest, oxlint and their dependencies) are
not distributed with the simulator. Their licenses are MIT, ISC, BSD-3-Clause,
Apache-2.0 and MPL-2.0.

## Trademarks

RabbitMQ is a trademark of Broadcom Inc. and/or its subsidiaries. The name is used
only to describe what this software simulates. This project is not affiliated with,
endorsed by or sponsored by Broadcom Inc. It uses no RabbitMQ logos and contains no
RabbitMQ source code. Version information in `docs/` summarises public release notes
and links to the sources.

Chainguard, Docker, GitHub and other names are trademarks of their respective owners.

## Acknowledgements

Inspired by the original RabbitMQ Simulator (maintained until 2015) and by
[rmq.racoelho.com.br](https://rmq.racoelho.com.br/). No code was taken from either.
