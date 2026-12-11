# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub:
**Security → Report a vulnerability** in this repository. Do not open a public issue.
You will get an answer within a few days.

## How this project keeps dependencies current

The simulator runs entirely in the browser and makes no network requests, but
its dependencies and container image still ship to users. The rules:

- **Always the newest stable release**, pinned to an exact version (`save-exact`).
  The lockfile is committed and installs use `npm ci`.
- **Three-day cooldown** for new releases (Renovate `minimumReleaseAge`,
  `npm run deps:update`). Most malicious npm releases are found and removed within
  that window. **Security fixes skip the cooldown.**
- **No install scripts**: `.npmrc` sets `ignore-scripts=true`, which blocks the most
  common npm supply-chain attack path.
- **Few dependencies**: a new runtime dependency needs a reason. Prefer platform
  APIs (for example `CompressionStream` instead of a compression library).
- **Scanning**: `npm audit` and Trivy (filesystem and image) run on every push, on
  every pull request and every night. Any known vulnerability fails the build.
- **Container**: distroless Chainguard base images pinned by digest, non-root user,
  read-only root filesystem compatible, SBOM and provenance attestations.
- **GitHub Actions** are pinned by commit SHA, not by tag.

## Supported versions

Only the latest commit on `main` and the most recent release receive fixes.
