# Air-gapped use

The simulator never talks to the network: no CDN, no web fonts, no analytics, no update
checks. The container's Content Security Policy enforces this (`connect-src 'none'`).
Only two things need the internet: building it (npm packages, base images) and the
"Learn more" links to the RabbitMQ documentation in the learning path.

The offline bundle closes the build gap. Create it on a connected machine with Docker:

```sh
npm run airgap:bundle                        # images for linux/amd64
PLATFORM=linux/arm64 npm run airgap:bundle   # images for linux/arm64
```

The result is `airgap/rabbitmq-simulator-<version>-<arch>.tar`. Copy it across the air gap
and unpack it:

```sh
tar -xf rabbitmq-simulator-<version>-<arch>.tar
cd rabbitmq-simulator-<version>-<arch>
sha256sum -c SHA256SUMS        # macOS: shasum -a 256 -c SHA256SUMS
```

| File | Contents |
|---|---|
| `rabbitmq-simulator.html` | the whole app in one file |
| `images/rabbitmq-simulator.tar` | the container image `rabbitmq-simulator:<version>` (<arch>) |
| `images/base-images.tar` | the pinned Chainguard build and runtime images, for rebuilding |
| `npm-cache.tar.gz` | every npm package of the lockfile, for Linux x64/arm64 and the bundling machine |
| `source.tar.gz` | the source of commit `<revision>` |
| `sbom.cdx.json` | CycloneDX SBOM of the image (when Trivy was installed while bundling) |
| `LICENSE`, `NOTICE` | project licence; third-party notices are inside the app and the image |

## Option 1: open the file

Open `rabbitmq-simulator.html` in a browser. Nothing else is needed. Some browsers limit
storage for `file://` pages; the app then says so and you keep scenarios by exporting them.

## Option 2: run the image

```sh
docker load -i images/rabbitmq-simulator.tar
docker run --rm -p 8080:8080 --read-only --tmpfs /tmp rabbitmq-simulator:<version>
```

Then open http://localhost:8080. The image works with Podman too (`podman load -i ...`).
To serve it from an internal registry, copy it there without Docker, for example with
`skopeo copy docker-archive:images/rabbitmq-simulator.tar docker://registry.internal/rabbitmq-simulator:<version>`.
Orchestrators probe `GET /healthz`.

## Option 3: rebuild from source, offline

With Docker (23 or newer):

```sh
docker load -i images/base-images.tar
tar -xzf npm-cache.tar.gz            # creates ./npm-cache
tar -xzf source.tar.gz               # creates ./rabbitmq-simulator-<version>
docker build --network=none --build-context npm-cache=./npm-cache \
  -t rabbitmq-simulator:<version> rabbitmq-simulator-<version>
```

`--network=none` proves that nothing is downloaded: the build fails if a package is
missing from the cache. The build runs all checks and tests before it produces the image.

Without Docker, with Node.js 24.14 or newer:

```sh
tar -xzf npm-cache.tar.gz && tar -xzf source.tar.gz
cd rabbitmq-simulator-<version>
npm ci --offline --cache ../npm-cache
npm run check && npm run build:single   # dist-single/index.html
```

## Keeping it current

The bundle is a snapshot. Security fixes reach it only by building a new bundle on the
connected side (`npm run deps:update`, then `npm run airgap:bundle`) and carrying it over.
