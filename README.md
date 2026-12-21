<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/client/public/LOGO_DARK.svg">
    <source media="(prefers-color-scheme: light)" srcset="apps/client/public/LOGO_LIGHT.svg">
    <img alt="Trainingload.ai" src="apps/client/public/LOGO_LIGHT.svg" width="420">
  </picture>
</p>

<h1 align="center">Trainingload.ai — Open-source training analysis and AI coaching</h1>

[![mcptry](https://mcptry.com/badge/io.github.trainingload-ai/trainingloadai)](https://mcptry.com/servers/io.github.trainingload-ai/trainingloadai)

<p align="center">
  A self-hosted endurance training platform for runners, cyclists, and multi-sport athletes.
</p>

<p align="center">
  <a href="https://trainingload.ai">Website</a> ·
  <a href="https://trainingload.ai/docs">Documentation</a> ·
  <a href="SELF_HOSTING.md">Self-hosting</a> ·
  <a href="README_ZH.md">简体中文</a> ·
  <a href="LICENSE">AGPL-3.0-only</a>
</p>

> [!IMPORTANT]
> Production installation uses only an exact-version, signature-verified Docker release bundle from GitHub Releases. The source workflow below is intended for evaluation and development rather than production installation.

## What is Trainingload.ai?

Trainingload.ai turns completed workouts into training context you can act on. Import FIT, TCX, or GPX files, connect Intervals.icu or Garmin Personal API with personal keys, inspect pace, heart-rate, power, route, 24×7 health, and load data, then connect that evidence to your single continuous primary plan on **Calendar**.

This repository provides an **open-source, self-hosted training app**. Your structured data stays in your PostgreSQL instance, uploaded files stay on local storage, and official telemetry is disabled. The AI coach supports OpenAI, DeepSeek, OpenRouter, DashScope, and custom OpenAI-compatible services, with configurable API keys, base URLs, and models.

Trainingload.ai is designed around a complete training loop:

**plan → complete a workout → analyze the activity → review training load → confirm the next adjustment**

For athletes comparing an open-source, self-hosted alternative to TrainingPeaks, Intervals.icu, or Runalyze, Trainingload.ai focuses on combining running and cycling analysis, PMC-style load trends, planning, and an AI coach that connects to supported providers. Feature coverage is different, so review the [self-host boundaries](#self-host-boundaries) before migrating.

## Product preview

These screens are rendered from the current Self-host Client with deterministic sample data.

![Trainingload.ai self-host training dashboard](apps/docs/public/readme/web-home-dark-v2-en.png)

| Training calendar | AI coach |
| --- | --- |
| ![Trainingload.ai self-host training calendar](apps/docs/public/readme/web-calendar-dark-v2-en.png) | ![Trainingload.ai self-host AI coach](apps/docs/public/readme/web-coach-dark-v2-en.png) |

## Key features

- **Single continuous primary plan on Calendar** — manage running, cycling, swimming, strength, and stretching workouts on one continuous calendar; append official running templates without overwriting existing sessions, mark `REST`/`SICK`/`INJURED`/`VACATION`/`NOTE` Day Markers, and compare planned vs. completed load.
- **Dual-container AI Coach (BYOK)** — use the companion right-hand side panel alongside Calendar or the full `/ai-coach` workspace with OpenAI, DeepSeek, OpenRouter, DashScope, or custom OpenAI-compatible providers. Stage schedule, Day Marker, metric, competition, `athlete.md` memory, and activity proposals in one unified confirmation bar with conflict warnings, and trigger on-demand Activity AI Reviews.
- **24×7 health records and strength exercise library** — review sleep stages, HRV, resting heart rate, stress, Body Battery, SpO2, and steps on `/health` with monthly baseline calibration, and manage standard/custom strength exercises in `/exercise-library`.
- **Activity import, workout editor, and device sync** — upload FIT, TCX, and GPX files, build structured workouts (visual builder or endurance/strength DSL, including cycling dual `power + cadence` targets and swimming pool-length checks), connect Intervals.icu (including 7-day planned-workout sync) and Garmin Personal API on Self-host (Cloud additionally provides OAuth and 6-platform automatic planned-workout push to Garmin, Intervals.icu, Wahoo, COROS, Suunto, and Apple Watch WorkoutKit).
- **Training load and fitness trends** — follow TSS or TRIMP-based load, Intensity Factor, CTL, ATL, TSB, Home PMC/Power/Pace/Heart Rate deep analysis, zones, thresholds, and effective VO2max context.
- **Local data ownership** — training data stays in your own PostgreSQL database and uploaded files stay on your own server. You can export or delete account data at any time, with documented backup and restore workflows.
- **Open maps** — self-host includes activity route maps (`/map`) powered by MapLibre, with support for OpenFreeMap, OSM-compatible map services, and custom map configurations.
- **Internationalized product and docs** — the application and documentation include multiple locales, with English fallback where a translation is incomplete.

AI output is training guidance, not medical diagnosis. Training metrics are models and should be interpreted together with context and how you feel.

## Evaluate self-host from source

Requirements: Docker Engine or Docker Desktop with Compose v2, Node.js 22+, pnpm 9+, 2 CPU, 2 GiB RAM, and at least 5 GiB of free disk space.

```bash
corepack enable
pnpm install --frozen-lockfile

# Inspect the initialization plan, then create local secrets and data folders.
pnpm self-host -- init --dry-run --json
pnpm self-host -- init --json

# Inspect the Docker source-build plan, then build and start the complete stack.
pnpm self-host -- start --source --dry-run --json
pnpm self-host -- start --source --json
```

Open [http://localhost:43210](http://localhost:43210), enter your name, and complete onboarding. The default listener is `127.0.0.1`; keep it on loopback unless you provide an authenticated HTTPS reverse proxy.

The management CLI generates three independent instance secrets and never prints them. It starts PostgreSQL, a permission initializer, database migrations, Server, and Client. Docs and Caddy are not part of the runtime stack.

Production installation uses the exact-version release bundle described in [SELF_HOSTING.md](SELF_HOSTING.md). CI builds, scans, and signs `linux/amd64` and `linux/arm64` images, and the bundle pins every image by digest.

## Self-host architecture

```mermaid
flowchart LR
    Browser[Browser] --> Client[Next.js Client and BFF]
    Client --> Server[NestJS Server]
    Server --> Database[(PostgreSQL)]
    Server --> Files[Local file storage]
    Server -. optional outbound .-> AI[Owner-selected AI provider]
    Server -. optional outbound .-> Intervals[Intervals.icu API]
    Server -. optional outbound .-> Garmin[Garmin Personal API]
```

The browser reaches one Client port. The Server and PostgreSQL stay on the private Compose network. Uploaded files use local storage, notifications stay in the application, and AI providers, Intervals.icu, and Garmin Personal API are optional outbound connections. COROS MCP is not enabled on Self-host.

### Self-host boundaries

| Area | Self-host behavior |
| --- | --- |
| AI | OpenAI, DeepSeek, OpenRouter, DashScope, or a custom OpenAI-compatible service |
| Imports | FIT, TCX, GPX, Intervals.icu personal API key, and Garmin Personal API |
| Maps | MapLibre with OpenFreeMap, OSM-compatible, or custom map configuration |
| Storage | PostgreSQL plus local uploaded-file storage |
| Product access | Core training features and BYOK AI are available directly |
| Telemetry | Official telemetry is fixed off in the signed self-host configuration |
| Network | Loopback by default; remote exposure is an operator security decision |

See [known limitations](SELF_HOST_KNOWN_LIMITATIONS.md) before choosing a production topology.

## Repository layout

| Path | Purpose |
| --- | --- |
| `apps/client` | Next.js product UI and same-origin BFF |
| `apps/server` | NestJS API, training domain services, workers, and self-host entrypoint |
| `apps/docs` | Product documentation and training knowledge site; built separately |
| `packages/prisma` | Prisma schema, generated Client, and self-host migration lineage |
| `packages/messages` | Client and server message catalogs |
| `packages/shared` | Shared training contracts, types, and plan templates |
| `scripts/selfhost` | Install, lifecycle, backup, restore, diagnostics, and release verification tools |
| `docker/selfhost` | Machine-readable image, Compose, and release contracts |

## Development

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm prisma:generate
pnpm boundary:check
pnpm messages:check
pnpm selfhost:inventory:check
pnpm build:selfhost
pnpm test:selfhost

# Regenerate the deterministic Self-host screenshots used in this README.
pnpm screenshots:readme
```

Build the documentation separately with `pnpm docs:build`. Running the product does not require the Docs application.

Cross-package dependencies must use declared package exports rather than unpublished internal paths.

## Documentation

Self-host supports connecting Garmin with a [Garmin Personal API](apps/docs/content/docs/en/self-host/garmin-personal-api.mdx) key. COROS MCP is not enabled on Self-host. The managed/closed-source product adds Garmin Developer API separately.

- [Architecture and deployment composition](ARCHITECTURE.md)
- [Install and configure self-host](SELF_HOSTING.md)
- [Operate and troubleshoot an instance](SELF_HOST_OPERATIONS.md)
- [Known limitations](SELF_HOST_KNOWN_LIMITATIONS.md)
- [Back up and restore](BACKUP_RESTORE.md)
- [Upgrade and roll back](UPGRADE.md)
- [Get support](SUPPORT.md)

## Contributing, security, and license

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) before participating. Use [SUPPORT.md](SUPPORT.md) for product and deployment questions. Report vulnerabilities through the private process in [SECURITY.md](SECURITY.md), never through a public issue.

Trainingload.ai public code is licensed under [AGPL-3.0-only](LICENSE). External contributions are accepted under the same license. A separate written agreement is required before a contribution can be used under a separate commercial license.

## Desktop application

The AGPL desktop app lives in [`apps/desktop`](apps/desktop/README.md). It packages this same checkout's Client, Server, and migrations with Electron and PGlite. Build with `pnpm desktop:build` and run with `pnpm desktop:start`; see the desktop README for local packaging and signing status.
