# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Every release is also a container image with the
same tag on [Docker Hub](https://hub.docker.com/r/andrlange/rabbitmq-simulator/tags).

## [Unreleased]

## [1.1.2] - 2026-12-30

A better start page, and the learning path and version guide as pages of their own.

### Added

- The learning path and the version guide are also available as normal web pages in English and
  German (`/learn/`, `/versions/`, `/de/`). They are easy to read, link to and print, work without
  JavaScript, and link to the simulator and the matching RabbitMQ documentation.
- "About" in the top bar and in the command palette: what the simulator does, its version and
  licence, and links to the source code, the RabbitMQ website and its documentation.

### Changed

- The start page shows a short introduction while the app loads.
- The top bar fits on phones from 320 px width.
- The hosted build has a page directory per chapter; `sitemap.xml` and the canonical links cover all
  pages. The single file is unchanged in use and contains no links to these pages.

### Fixed

- Changing a setting no longer fails when the browser offers no storage or refuses to save; the
  setting then applies until the page is closed.

## [1.1.1] - 2026-12-21

Security release for the container image. The app itself is unchanged.

### Security

- The container image uses a current nginx base image with glibc 2.44-r34 (CVE-2026-136270,
  CVE-2026-146838).
- Node.js 26.15.1 in the container build stage and in CI (CVE-2026-143945, `JSON.parse`
  use-after-free in V8). The runtime image contains no Node.js and was not affected.

## [1.1.0] - 2026-12-13

More room and a better overview in the topology view.

### Added

- The element palette and the details panel collapse to slim bars at the side and expand again;
  the choice is remembered.
- Event trace, metrics and problems open in a large window on top of the app, with the filter,
  the whole kept trace and play/pause. On phones it fills the screen.
- Overview map of the whole canvas with a frame around the visible part; drag or scroll in it to
  navigate, and show or hide it with the button in the zoom controls.
- The zoom level appears next to the controls whenever it differs from 100 %; a click resets it.
- The simulator version is shown as a badge next to the title.
- All new actions are in the command palette as well.

### Changed

- The default zoom is one step further out: that scale is now shown as 100 %.

### Fixed

- On phones the floating simulation bar was wider than the screen and cut off at both ends.
- The zoom buttons had a bright native border and a clipped focus ring in dark mode.

## [1.0.2] - 2026-12-11

### Fixed

- `sitemap.xml` is served as `application/xml` (nginx's `mime.types` had turned it into `text/xml`).

## [1.0.1] - 2026-12-11

Search engines and hosting.

### Added

- `robots.txt` and `sitemap.xml`, and a canonical link header, built by nginx from the request host
  (and `X-Forwarded-Proto` behind a TLS proxy), so the same image works on any domain.
- Favicon (a file for hosted builds, embedded in the single file), a descriptive title and
  description, Open Graph tags, `WebApplication` structured data and a `<noscript>` summary.

### Fixed

- Unknown paths now return a real 404 page instead of the app: routing uses the URL fragment, so
  the SPA fallback was never needed (search engines reported every path as a duplicate page).

## [1.0.0] - 2026-12-11

First release. The simulator covers the full planned scope.

### Added

- **AMQP 0-9-1 core**: default, direct, fanout, topic and headers exchanges, alternate
  exchanges, exchange-to-exchange bindings, CC/BCC, `mandatory`, publisher confirms,
  transactions, direct reply-to; classic queues with length limits, all overflow modes,
  TTL, priorities, dead lettering with `x-death`, exclusive and auto-delete queues,
  `x-expires`; prefetch, ack/nack/reject, consumer priority, exclusive consumers, global QoS,
  consumer timeout; policies and operator policies.
- **Quorum queues**: delivery limits and poison messages, at-least-once dead lettering, TTL,
  single active consumer, 2 and 32 priority levels, delayed retry, delayed and deferred messages.
- **Streams**: chunks, segments, retention by size and age, all offset specifications, server-side
  offset tracking, sub-entry batching, super streams, Bloom filters, AMQP 1.0 filter expressions
  and SQL filters, `x-stream-initial-offset`.
- **Protocols and plugins**: AMQP 1.0, MQTT 3.1.1/5, STOMP, the stream protocol, Web-MQTT and
  Web-STOMP; consistent-hash, local-random, delayed-message, event and recent-history exchanges;
  shovel and federation, also between clusters; memory and disk alarms, message size and vhost
  limits, credit flow; message interceptors.
- **Cluster simulation**: nodes with availability zones, failures and partitions, Mnesia partition
  strategies and Khepri, quorum queue and stream elections, classic mirrored queues (3.x), node-bound
  classic queues, reconnecting clients, several clusters side by side.
- **Version gating** for every minor version from 3.5 to 4.4, with a "what changes" dialog and a
  version guide.
- **Tools**: canvas and equivalent list view, inspector with info buttons, demo catalog (46 scenarios),
  throughput mode, streams view, time travel, undo/redo, multi-select, command palette, shortcut overview,
  lint hints, scenario and `definitions.json` import/export, `rabbitmqadmin`/`rabbitmqctl` export,
  share links, autosave.
- **Learning**: a learning path with ten chapters, diagrams, quizzes and a presentation mode, and
  eight exercises with automatically checked goals.
- **Delivery**: a single offline HTML file (also under `CSP: sandbox allow-scripts`), a distroless
  OCI image for amd64 and arm64, and an air-gapped bundle. Six languages, light and dark themes,
  WCAG 2.2 AA as the target.

[Unreleased]: https://github.com/andrlange/rabbitmq-simulator/compare/v1.1.2...HEAD
[1.1.2]: https://github.com/andrlange/rabbitmq-simulator/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/andrlange/rabbitmq-simulator/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/andrlange/rabbitmq-simulator/compare/v1.0.2...v1.1.0
[1.0.2]: https://github.com/andrlange/rabbitmq-simulator/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/andrlange/rabbitmq-simulator/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/andrlange/rabbitmq-simulator/releases/tag/v1.0.0
