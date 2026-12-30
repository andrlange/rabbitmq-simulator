# RabbitMQ Simulator: project guide

Visual RabbitMQ simulator that runs entirely in the browser. It covers queues **and** streams,
gated by the selected RabbitMQ version (**3.5 to 4.4**). There is no backend. It is a
**planning, testing and training tool**: design topologies, understand routing and semantics,
play through failure cases, explore cluster behaviour.

References: the original RabbitMQ Simulator (until 2015) and https://rmq.racoelho.com.br/
(React Flow canvas with producer/exchange/queue/consumer, examples, import/export, AMQP 0-9-1
basics only). We go much further: queue types, streams, version gating, cluster simulation,
accessibility, six languages.

**Language:** everything in the repository is English (code, identifiers, comments, commits,
docs). UI text comes only from i18n keys. The user talks to Claude in German.

---

## 1. Goals, non-goals, anti-goals

**Goals**
- Simulate all RabbitMQ messaging features with correct semantics for the selected version.
- Make ingress (publishers, protocols, confirms, flow control) and egress (consumers, prefetch,
  acks, redelivery) visible.
- Full stream support: offsets, retention, filters, super streams, single active consumer.
- Then: cluster simulation (nodes, replication, leader election, failures, partitions, placement).
- Runs offline from one HTML file **and** as a container.
- Keep state locally (IndexedDB), export, import, share by link (no server).

**Non-goals**
- No real broker, no real network connections, no time-critical delivery of real payloads.
- No operational HA/replication (no backup, no real failover); the cluster is a model only.
- No performance guarantees: throughput and memory figures are model estimates and labelled as such.
- No Tanzu-only (commercial) features such as the JMS queue type, leader migration plugin or
  federation v2. At most an info note.

**Anti-goals** (a failure even if it "works")
- Semantics that differ from real RabbitMQ without the UI saying so.
- A feature that does not exist in the selected version can still be used.
- Mouse/drag-and-drop only: every action must work with the keyboard and in the list view.
- Generic "AI look" (gradients, glass effects, neon on black, emoji icons, card kits).

---

## 2. Tech stack

| Area | Choice | Why |
|---|---|---|
| Build | **Vite 8** + **TypeScript 7** (native compiler), strict | fast, worker support, single-file plugin |
| UI | **React 19** | largest ecosystem for node editors and accessible components |
| Canvas | **@xyflow/react** (React Flow) | mature graph editor (zoom, pan, minimap, custom nodes/edges) |
| Accessible components (next) | **React Aria Components** | keyboard, focus, screen readers, overlays done right |
| UI state | **Zustand** | small, selector based |
| Simulation | own **engine in pure TS**; moves into a **Web Worker** with a small typed message bridge (no Comlink) | UI stays smooth; engine is framework-free and testable |
| Persistence | **Dexie** (IndexedDB); prefs in localStorage | versioned schemas with migrations; in-memory fallback |
| Sharing | scenario JSON → `CompressionStream` → base64url in the **URL fragment** (`#s=…`) | no dependency, no server; the fragment never reaches a host |
| i18n | **i18next** + react-i18next; `Intl` for numbers/dates | EN, DE, ES, IT, FR, NL |
| Charts (later) | **uPlot** | tiny and fast for live rates |
| Styling | CSS custom properties (tokens) + plain CSS | full theme control, no utility-class look |
| Fonts | **Atkinson Hyperlegible Next** + **Mono**, self-hosted via @fontsource (OFL-1.1) | designed for legibility; offline |
| Routing | hash based (`#/topology`, `#/versions` …) | works under `file://` and on any static host |
| Lint | **oxlint** with type-aware rules (tsgolint), `--deny-warnings` | typescript-eslint does not support TypeScript 7; oxlint has far fewer dependencies |
| Tests | **Vitest**; later **Playwright** + **@axe-core/playwright** | semantics and accessibility checked automatically |
| Container | **Chainguard** `node` (build) → **Chainguard** `nginx` (runtime), pinned by digest | distroless, non-root, near-zero CVEs, signed, SBOMs |

Add a dependency only when it is needed now (CVE surface). Prefer platform APIs.

### Two build targets
1. **`npm run build:single`** → `dist-single/index.html`: one file, works from `file://`.
   `vite-plugin-singlefile`, worker inlined (`?worker&inline`), fonts as data URLs, license
   texts embedded. No service worker (impossible under `file://`).
2. **`npm run build`** → `dist/`: normal multi-file build for the container / static hosting
   (PWA via `vite-plugin-pwa` later), plus the static pages below.

**Static pages** (hosted build only, `build/pages/`): the learning path and the version guide as HTML in
English and German (`/learn/<chapter>/`, `/versions/`, `/de/…`), generated from `src/data/learn/`,
`src/data/releases.ts` and the locale files. Never write page content by hand; a new chapter needs a
title and documentation links in `build/pages/texts.ts`. No scripts and no inline styles (CSP), relative
links only, no domain in the build: nginx adds the canonical `Link` header and fills the origin into
`sitemap.xml`. `RMQSIM_HOSTED` tells the app whether the pages exist. Checks: `build/pages/site.test.ts`,
`npm run check:builds` (after both builds), `npm run container:check` (against an image).

**Air-gapped and embedded** (check on every change)
- The single file must keep working under `Content-Security-Policy: sandbox allow-scripts`
  (opaque origin: no storage, no module scripts by URL). Portals take it from the stable path
  `/opt/rabbitmq-simulator/rabbitmq-simulator.html` in the image (never move it) and read
  `<meta name="rabbitmq-simulator-version">`. `src/offline.test.ts` guards both.
- `npm run airgap:bundle` builds the offline bundle (docs/airgap.md); the Dockerfile builds with
  `--network=none` from a vendored npm cache. No `# syntax=` line in the Dockerfile.

**`file://` pitfalls** (check on every change)
- No `fetch()` of local files, no dynamic imports of external chunks in the single build.
- IndexedDB under `file://` depends on the browser (Safari/Firefox partly restricted): probe
  storage at startup, otherwise use memory plus a clear hint "export the scenario to keep it".
- No external resources (CDNs, Google Fonts, analytics). The app makes **zero** network requests
  (the container CSP enforces `connect-src 'none'`).

---

## 3. Dependencies and CVEs (mandatory)

- Always the **newest stable release** of every dependency, pinned exactly (`.npmrc save-exact`),
  lockfile committed, installs with `npm ci`.
- **3-day cooldown** for new releases (Renovate `minimumReleaseAge`, `npm run deps:update`).
  **Security fixes skip the cooldown** (`npm run deps:update -- --cooldown=0`).
- `.npmrc` sets `ignore-scripts=true`. Never enable install scripts without a documented reason.
- `npm audit --audit-level=low` and Trivy (fs + image) must be clean; CI fails otherwise and
  also runs nightly. Locally: `npm run security`, `npm run container:build`.
- Base images pinned by multi-arch index digest; GitHub Actions pinned by commit SHA (with the
  version as comment). Renovate updates both.
- Before adding a dependency: check maintenance, license (must be compatible with Apache-2.0),
  transitive dependency count, and `npm audit`.
- Before claiming "up to date": run `npm outdated` and `npm audit` and report the output.

---

## 4. Architecture

```
src/
  engine/            # pure TS simulation, NEVER imports from ui/ or react
    model.ts         # AMQP types, reply codes, AmqpError
    version.ts       # supported versions, comparison
    features.ts      # version gating: featureStatus / isAvailable(featureId, version)
    rng.ts           # seeded PRNG (deterministic)
    scheduler.ts     # virtual clock, discrete-event queue
    routing/         # topic.ts, headers.ts, router.ts (exchanges, e2e bindings, AE, default exchange)
    queues/          # classic.ts; later quorum.ts, stream.ts, superStream.ts
    broker.ts        # one vhost: declare/bind/publish/consume/ack/nack, TTL, overflow, DLX, confirms
    (later) cluster/, protocol/, worker.ts
  data/
    site.ts          # public addresses (repository, rabbitmq.com)
    releases.ts      # "what's new" content per version (EN required, other locales optional)
    learn/           # learning path: types, diagrams, one content file per language
  i18n/              # index.ts + locales/{en,de,es,it,fr,nl}.json
  ui/                # App shell, TopBar, NavRail, views/, prefs (zustand, persisted)
  styles/            # tokens.css (light/dark/contrast), app.css
build/               # Vite plugins: third-party license collection; pages/ = static pages (learning path, version guide)
deploy/              # nginx.conf, security-headers.conf
scripts/             # update-deps.mjs, container-build.sh, check-builds.mjs, container-check.mjs
docs/                # rabbitmq-versions.md (research, sources)
mocks/               # static design mock (not part of the build)
```

**Rules**
- `engine/` is deterministic: same scenario + same seed ⇒ identical event trace. No `Date.now()`,
  `Math.random()`, `performance.now()` or `new Date()` (a test enforces this).
- The UI talks to the engine through a narrow command/query API (`dispatch(cmd)`,
  `subscribe(snapshot)`); snapshots are throttled per frame.
- Every version-dependent rule asks `features.ts`. No scattered version comparisons.
- Every feature has a stable id (e.g. `qq.delayedRetry`) used in `features.ts`, engine, UI gating
  and the version guide.
- Engine errors are `AmqpError` with real AMQP reply codes; the UI maps codes to i18n text.
  Declaration hints are `DeclareWarning` codes, never prose.

### Simulation model
- **Discrete-event simulation** with a virtual clock; play, pause, single step (next event),
  speed 0.25×–50×, reset, seek (deterministic replay from the start).
- **Two levels of detail**
  - *Message mode*: every message is an object with properties/headers/history, animated.
    For learning and debugging (up to a few hundred msg/s).
  - *Throughput mode*: rates and depths as flows (fluid approximation) for capacity planning
    (10k+ msg/s). No per-message animation, but depths, latencies, memory/disk estimates.
- Producer/consumer behaviour via profiles: constant rate, burst, Poisson, schedule; processing
  time distribution; failure rate (nack/reject).

---

## 5. Scope

Milestones are the order of implementation. Every item is version-gated where applicable.

### M1 – AMQP 0-9-1 core (queueing)
- [x] Default exchange; **direct, fanout, topic, headers** (`x-match all/any`, `any-with-x/all-with-x` ≥3.10)
- [x] Exchange options: internal, **alternate exchange**, exchange-to-exchange bindings, reserved `amq.*` names
- [x] Classic queues: server-named, redeclare equivalence, `x-message-ttl`, `x-max-length`,
  `x-max-length-bytes`, `x-overflow` (drop-head, reject-publish ≥3.7, reject-publish-dlx ≥3.8),
  `x-dead-letter-exchange`, `x-dead-letter-routing-key`, `x-max-priority`, `x-queue-mode` hints
- [x] Publish: properties, per-message `expiration`, `mandatory` + basic.return, **publisher confirms**, CC/BCC
- [x] Consume: push and `basic.get`, per-consumer **prefetch**, auto/manual ack, ack/nack/reject, `multiple`, requeue, cancel
- [x] Dead lettering with `x-death` / `x-first-death-*` (≥3.7), reasons rejected/expired/maxlen, cycle detection
- [x] Consumer priority (`x-priority`), exclusive consumers, global QoS (deprecated ≥3.13), consumer timeout
- [x] Exclusive / auto-delete queues and `x-expires` (needs connections), transactions
- [x] **Direct reply-to** (`amq.rabbitmq.reply-to`), RPC pattern (client reply_to/correlation id, RPC server consumers)
- [x] Policies and operator policies (priority, pattern, apply-to); "effective arguments" in the inspector
- [x] Simulation runner: producers/consumers with profiles on the scheduler, Web Worker bridge (main-thread fallback)
- [x] Topology editor (React Flow) with equivalent list view; inspector; event trace; message inspector; live metrics
- [x] Scenario JSON and `definitions.json` import/export, share links, autosave and named saves
- [x] Demo catalog (`src/data/catalog.ts`): work queue, pub/sub, routing, topics, headers, DLX retry, alternate exchange,
  overflow, priority, TTL, prefetch, auto-ack, exchange-to-exchange, mandatory; stream and cluster demos are listed but
  locked until M3/M5
- [x] RPC demo

### M2 – Quorum queues
- [x] `x-queue-type: quorum`, delivery limit (default 20 from 4.0), poison message handling,
  requeue semantics (to the back ≥3.10), delivery vs. acquired count (4.3)
- [x] At-most-once / at-least-once dead lettering (≥3.10), message TTL (≥3.10)
- [x] Single active consumer (≥3.8; consumer priority from 4.0), consumer priority (`x-priority`)
- [x] Priorities: 2 levels (4.0–4.2), 32 strict levels (≥4.3)
- [x] Delayed retries (≥4.3), consumer timeout (global default; argument ≥4.3), delayed messages (≥4.4)
- [x] Deferred messages (≥4.4)
- [x] Side-by-side comparison classic vs. quorum for the same topology (demo)
- [x] Info button (i) with a short explanation for every component and option; "Align" canvas action
- [x] Capsule animation follows each message hop by hop (publish, routing, delivery), never two hops at once

### M3 – Streams
- [x] `x-queue-type: stream`; append-only log with chunks and segments; retention `x-max-age`,
  `x-max-length-bytes`, `x-stream-max-segment-size-bytes`
- [x] Consumer offsets: first, last, next, absolute, timestamp; server-side offset tracking
- [x] AMQP access rules (prefetch required, manual ack, no basic.get/purge)
- [x] Sub-entry batching/compression (throughput mode only)
- [x] **Super streams** (≥3.11): partitions, routing (hash via murmur3 / key), single active consumer per partition
- [x] **Filters**: Bloom filter `x-stream-filter-value` (≥3.13), chunk skipping + client-side filtering
- [x] AMQP 1.0 filter expressions (≥4.1), SQL filters (≥4.2): broker-side, AMQP 1.0 stream consumers
- [x] `x-stream-initial-offset` (≥4.4)
- [x] Visualisation: log band with offsets, segment dividers, consumer cursors, retention boundary
- [x] Stream demos (replay, retention, super stream, filtering); definitions.json import/export of streams and super streams

### M4 – Protocols and plugins
- [x] Client protocol profiles: AMQP 0-9-1, AMQP 1.0 (≥4.0; outcomes released/modified/rejected, no
  mandatory), MQTT 3.1.1/5 (MQTT 5 ≥3.13; topic translation, QoS 0/1, subscription queues on a topic
  exchange, `mqtt.durable_queue_type` quorum ≥3.10), STOMP (destinations shown), stream protocol (≥3.9)
- [x] Web-MQTT/Web-STOMP (same semantics as MQTT/STOMP; transport only), MQTT 5 extras (message expiry,
  session expiry; shared subscriptions are refused because RabbitMQ does not support them)
- [x] Exchange plugins: consistent-hash (weights, hash-header/property), local-random (≥4.0),
  delayed-message (community, deprecated ≥4.3; held messages), event exchange
- [x] Recent history exchange
- [x] Shovel (dynamic; ack modes, delete-after) and federation (exchange with max-hops, queue), modelled inside
  one vhost; `definitions.json` import/export as parameters and policies
- [x] Links between simulated clusters (shovel and federation across clusters, WAN outages)
- [x] Flow control: memory/disk alarms with `connection.blocked`, max message size (≥3.8; 16 MiB default ≥4.0),
  vhost limits (max queues, max connections ≥3.7)
- [x] Credit flow (internal back pressure, throughput mode only)
- [x] Message interceptors (≥4.2): timestamp and routing node
- [x] Demos: consistent hash, delayed exchange, MQTT sensors, AMQP 1.0 outcomes, memory alarm, event exchange,
  shovel, federation

### M5 – Cluster simulation
- [x] Several nodes with optional AZ tags; stop/start nodes, isolate a node, heal; scheduled failures in the scenario
- [x] Metadata store: Mnesia (≤4.2), Khepri (experimental 3.13, default 4.2, only store ≥4.3), effect on partitions
- [x] Partition strategies `ignore`, `pause_minority`, `autoheal` (≤4.2); Raft/Khepri behaviour from 4.3
- [x] **Classic mirrored queues** (≤3.13): `ha-mode`, `ha-params`, `ha-sync-mode`, promotion of the oldest mirror,
  data loss on unsynchronised promotion; `ha-*` policies in `definitions.json`
- [x] **Quorum queues**: members, leader election (Raft terms visible), quorum loss, grow/shrink, rebalance,
  leader locator (`client-local`, `balanced` ≥3.10), initial group size, AZ placement (≥4.4)
- [x] **Streams**: leader + replicas, reading from replicas, election on failure
- [x] Classic queues bound to their node (unavailable while down, transient messages lost); client connections
  to a node and automatic reconnects
- [x] Cluster view (node columns, replica table, settings, scheduled failures), placement in the inspector,
  canvas badges; demos: quorum failover, network partition, classic queue on a failed node, classic mirrored,
  stream replicas
- [x] Several clusters side by side (federation/shovel between them)
- [x] Exclusive queues bound to the declaring connection (needs connections, see M1)

### Cross-cutting
- [x] **Version selector** (3.5 … 4.4). On change: diff dialog "what changes for this scenario?"
  (unavailable, removed, changed defaults). Unavailable options stay visible but disabled with a
  reason ("since 4.3" / "removed in 4.0").
- [x] **Version guide**: 3.5 → 4.4 with new features per version, filter by area. Source:
  `docs/rabbitmq-versions.md` → `src/data/releases.ts`. Only versions with genuinely new features.
- [x] **Import/export**: own versioned scenario format (JSON) **and** RabbitMQ `definitions.json`
  (import from a real management export; export as definitions) for planning real clusters.
- [x] Export as `rabbitmqadmin` / `rabbitmqctl` commands and policy JSON.
- [x] Linter hints, e.g. "queue without consumers and without TTL grows forever",
  "topic binding reaches no queue", "global QoS is deprecated".
- [x] **Learning path** (`#/learn`): chapters in `src/data/learn/<lang>.ts` (identical structure in all six
  languages, enforced by a test), diagrams in `src/data/learn/diagrams.ts` (layers, capsule animation,
  text version), quizzes, demo links, progress in localStorage, presentation mode (`#/learn/<chapter>/slides/<n>`).
  New chapters: write EN first, then translate; technical terms stay English.
- [x] Training mode: tasks with goal conditions, checked automatically (`src/data/training.ts`, every task
  has a tested solution; completion is part of the learning progress).
- [x] Collapsible palette and inspector, large event log window (full screen on phones), overview map,
  zoom badge (100 % = `BASE_ZOOM` in `src/ui/topology/zoom.ts`), app version badge.
- [x] Undo/redo, multi-select, auto layout, command palette (Ctrl/⌘+K), shortcut overview (`?`).
- [x] Time travel: jump to an event or a time, replay with the same seed (the host journals user actions
  and replays them; a new action after jumping back drops the recorded future).

---

## 6. UI/UX rules

**App, not website**
- Fixed app shell (`100dvh`), no page scrolling; panels scroll internally.
- Desktop: top bar · nav rail · palette · canvas · inspector · bottom panel (trace/metrics);
  panels collapsible, widths remembered.
- Tablet (< 1100px): palette as overlay, inspector as drawer.
- Phone (< 720px): bottom navigation, full-screen canvas (pannable), inspector as bottom sheet,
  floating simulation controls; touch targets ≥ 44×44 px.

**Design principle "pneumatic tube post"**
- Messages are capsules, bindings are tubes, queues show their depth as stacked capsules, streams
  are a log band with offsets. This is the *one* striking element; everything else stays quiet.
- Shapes encode types (exchange = diamond, queue = tube, stream = band with ticks,
  producer/consumer = rectangle). Colour is never the only signal.
- No gradients, glass/blur, card stacks with shadows, or emoji. Flush panels with 1px dividers;
  radius by hierarchy (panels 0, controls 6px, capsules round).
- Sentence case labels, no all-caps labels. Monospace **only** for real values (routing keys,
  arguments, offsets).
- Selects use the custom chevron (`--chevron` token) with fixed inner spacing; never rely on the
  native arrow position.
- Tokens live in `src/styles/tokens.css`. Amber is reserved for messages.

**Light/dark**
- Modes: system (default), light, dark; stored in prefs. `prefers-contrast: more` → stronger
  tokens; respect `forced-colors`.

**Accessibility** (target WCAG 2.2 AA)
- Text contrast ≥ 4.5:1, large text and graphical objects ≥ 3:1, in both themes.
- All sizes in `rem`; layout reflows at 400 % zoom without horizontal scrolling (except the canvas).
- Full keyboard operation; visible focus (2px, own token); skip link.
- The canvas has an **equivalent list/table view**: required for screen readers and keyboard users.
- Live regions for simulation events (throttled); `prefers-reduced-motion` stops capsule animation.

**Languages**: EN (fallback), DE, ES, IT, FR, NL
- All strings via keys; plurals via i18next; numbers/dates via `Intl`. Technical terms (exchange,
  queue, stream, binding, routing key, prefetch) stay English in every language.
- Initial language from `navigator.languages`, switchable, stored; `<html lang>` is set.
- A test enforces identical key sets in all six locale files.

---

## 7. Persistence

- Dexie database `rmqsim` (`src/persistence/db.ts`), schema v1: `scenarios` (named saves) and
  `session` (the autosaved current scenario). `snapshots` and `trainingProgress` come later;
  bump the schema version and test migrations. Prefs stay in localStorage.
- Debounced autosave of the current scenario; recently opened scenarios.
- Scenario format `{ formatVersion, rabbitmqVersion, seed, topology, policies, clients, layout, cluster }`,
  validated on import.
- Share links use only the URL **fragment**, never the query string.

---

## 8. Licensing and notices

- Project license: **Apache-2.0** (`LICENSE`, `NOTICE`). Copyright holder: "The RabbitMQ
  Simulator Authors".
- `build/licenses.ts` collects the licenses of every third-party package that ends up in the
  bundle and ships them: `dist/THIRD_PARTY_NOTICES.txt`, or embedded in the single-file
  `index.html` (`#third-party-notices`). Never remove it: MIT and OFL-1.1 require it.
- When a runtime dependency is added or removed, update the table in `README.md`.
- Trademark: "RabbitMQ is a trademark of Broadcom Inc. and/or its subsidiaries." Keep the
  disclaimer in README, NOTICE, the notices header and the container description. Never use
  RabbitMQ logos or copy RabbitMQ documentation text; summarise and link instead.

---

## 9. Deployment

**Locally without a server**: `npm run build:single`, open `dist-single/index.html`.

**Container** (`npm run container:build`, see README)
- `Dockerfile`: build stage `cgr.dev/chainguard/node:latest-dev@sha256:…` runs `npm ci`,
  `npm run check`, `npm run build` and removes source maps; runtime `cgr.dev/chainguard/nginx@sha256:…`.
- OCI labels (`org.opencontainers.image.*`), SBOM + provenance attestations, optional OCI layout tarball.
- nginx: port 8080, user 65532, only writes to `/tmp` (read-only root FS works), real 404 page (no SPA
  fallback: the app routes with the fragment), `robots.txt`/`sitemap.xml`/canonical `Link` header built from the
  request host and `X-Forwarded-Proto` (never hard-code a domain in the image),
  immutable cache for `/assets/`, `no-cache` for `index.html`, `.map` → 404, `/healthz`,
  strict CSP and security headers (`deploy/security-headers.conf`).
- Distroless: no shell, so no Docker `HEALTHCHECK`; orchestrators probe `/healthz`.

---

## 10. Commands

```
npm run dev              # Vite dev server
npm run check            # typecheck + lint + tests
npm run build            # multi-file build → dist/
npm run build:single     # single-file build → dist-single/index.html
npm run security         # npm audit + trivy fs
npm run deps:outdated    # list outdated dependencies
npm run deps:update      # update everything (3-day cooldown; --cooldown=0 for security fixes)
npm run check:builds     # checks dist/ and dist-single/ after both builds
npm run container:build  # OCI image with SBOM/provenance + container check + trivy image scan
npm run container:check  # pages, redirects, canonicals and sitemap of a built image
npm run airgap:bundle    # offline bundle: single file, images, npm cache, source, SBOM
```

## 11. Conventions

- TypeScript strict, `noUncheckedIndexedAccess`; no `any` and no unsafe type assertions (oxlint
  enforces this; use type guards).
- Every semantic rule gets a Vitest test with a link to the RabbitMQ docs page in a comment.
- Golden scenarios (later): scenario + seed + expected event trace as snapshot tests.
- New version/feature: first `docs/rabbitmq-versions.md` and `src/data/releases.ts` /
  `src/engine/features.ts`, then engine, then UI.
- New UI text: add the key to all six locale files.
- Accessibility is part of done: axe without violations, keyboard path tested.
- Before reporting work as done: `npm run check`, both builds and `npm run check:builds` pass.

## 12. References

- `docs/rabbitmq-versions.md`: features per version (basis for gating and the version guide)
- `mocks/index.html`: clickable design mock (topology, stream, cluster, versions; light/dark; six languages)
- RabbitMQ documentation: https://www.rabbitmq.com/docs

## 13. Open points

- Verify entries marked "(verify)" in `docs/rabbitmq-versions.md` against official release notes.
- Throughput mode shows rates, depths, Little's-law waits and memory/disk estimates with its assumptions;
  latency percentiles are left out (a fluid model cannot give them honestly).
- Container registry and image signing (cosign) once a registry is chosen.
