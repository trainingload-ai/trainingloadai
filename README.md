<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/client/public/LOGO_DARK.svg">
    <source media="(prefers-color-scheme: light)" srcset="apps/client/public/LOGO_LIGHT.svg">
    <img alt="TrainingLoad.ai" src="apps/client/public/LOGO_LIGHT.svg" width="420">
  </picture>
</p>

<h1 align="center">TrainingLoad.ai — Open-Source Endurance Training Platform, AI Coach &amp; Free MCP</h1>

<p align="center">
  <a href="https://mcptry.com/servers/io.github.trainingload-ai/trainingloadai"><img src="https://mcptry.com/badge/io.github.trainingload-ai/trainingloadai" alt="mcptry"></a>
</p>

<p align="center">
  Endurance training platform &amp; free remote MCP server for runners and cyclists — Official Cloud, Personal Desktop App, or Self-host Docker.
</p>

<p align="center">
  <a href="https://www.trainingload.ai">Official Cloud</a> ·
  <a href="https://www.trainingload.ai/features/mcp">MCP Server</a> ·
  <a href="apps/desktop/README.md">Personal Desktop</a> ·
  <a href="https://www.trainingload.ai/tools">Free Tools</a> ·
  <a href="https://www.trainingload.ai/docs">Documentation</a> ·
  <a href="SELF_HOSTING.md">Self-hosting</a> ·
  <a href="README_ZH.md">简体中文</a> ·
  <a href="LICENSE">AGPL-3.0-only</a>
</p>

> [!IMPORTANT]
> Production Self-host installation uses only an exact-version, signature-verified Docker release bundle from GitHub Releases. The source workflow below is intended for evaluation and development rather than production installation.

## What is TrainingLoad.ai?

TrainingLoad.ai is an **open-source endurance training platform** and **AI running & cycling coach** that turns completed workouts into training context you can act on. Run it on **Official Cloud** (zero-setup free tier), locally with the **Personal Desktop App** (Electron + PGlite, no Docker required), or on your own server via **Self-host (Docker)** — and connect your real training data to **Claude, ChatGPT, Gemini, Codex, Grok, and Cursor** through the free remote **TrainingLoad.ai MCP** server.

Import FIT, TCX, or GPX files (or explore our free [FIT/TCX/GPX converter & analyzer](https://www.trainingload.ai/tools) and pace calculators), sync supported sports platforms, inspect pace, heart-rate, power, route, 24×7 health, and **CTL/ATL/TSB training load**, then connect that evidence to your single continuous primary plan on **Calendar**.

TrainingLoad.ai is designed around a complete training loop:

**plan → complete a workout → analyze the activity → review training load → confirm the next adjustment**

For athletes evaluating an **open-source alternative to TrainingPeaks, Intervals.icu, and Runalyze**, TrainingLoad.ai combines running and cycling analysis, PMC-style CTL/ATL/TSB load trends, structured planning, an AI running & cycling coach, and remote MCP connectivity in one workflow. Feature coverage differs across deployment modes, so compare the options below and review the [self-host boundaries](#self-host-boundaries) before migrating.

## Choose how you run TrainingLoad.ai

| Pillar | Official Cloud | Personal Desktop App | Self-host (Docker) |
| --- | --- | --- | --- |
| **Best for** | Zero-setup athletes wanting full OAuth device sync, 6-platform watch push, and remote MCP | Individuals wanting a local native app with **no Docker required** | Privacy-first athletes and operators running their own server |
| **Runtime & storage** | Managed cloud + iOS/mobile companion ([trainingload.ai](https://www.trainingload.ai)) | Local **Electron + PGlite** app ([`apps/desktop`](apps/desktop/README.md)) | **AGPL-3.0** signed Docker stack with **PostgreSQL** + local files ([`SELF_HOSTING.md`](SELF_HOSTING.md)) |
| **Pricing & license** | Free tier available; optional paid upgrades | Open-source (`AGPL-3.0-only`); local data stays on your machine | Open-source (`AGPL-3.0-only`); official telemetry fixed off |
| **Device sync & watch delivery** | Full OAuth sync (Garmin, Strava, COROS, Intervals.icu, Wahoo, Suunto, Polar, plus Apple Health via TrainingLoad.ai iOS app) + **6-platform automatic planned-workout push** (Garmin, Intervals.icu, Wahoo, COROS, Suunto, Apple Watch WorkoutKit); Strava syncs completed activities | FIT, TCX, GPX import + Intervals.icu (with 7-day planned-workout sync) & Garmin Personal API | FIT, TCX, GPX import + Intervals.icu (with 7-day planned-workout sync) & Garmin Personal API |
| **AI Coach** | Managed AI running & cycling coach | Dual-container BYOK AI Coach (OpenAI, DeepSeek, OpenRouter, DashScope, custom OpenAI-compatible) | Dual-container BYOK AI Coach (OpenAI, DeepSeek, OpenRouter, DashScope, custom OpenAI-compatible) |
| **TrainingLoad.ai MCP** | Free remote MCP server (`https://api.trainingload.ai/mcp`) | Pair with Official Cloud for remote MCP | Pair with Official Cloud for remote MCP |

## TrainingLoad.ai MCP

[**TrainingLoad.ai MCP**](https://www.trainingload.ai/features/mcp) is a **free remote Model Context Protocol server** (`https://api.trainingload.ai/mcp`) built with **Streamable HTTP + OAuth 2.1 (PKCE)** — no local scripts, no self-managed tokens, and no sharing watch passwords with AI models.

- **Read-only by default, confirmation before calendar writes**: Ask your AI client to inspect CTL/ATL/TSB training load, workout splits, 24×7 recovery trends, or race pacing; any proposed calendar or workout change requires your explicit confirmation before saving.
- **Accurate platform sync boundaries**:
  - **Garmin & Intervals.icu**: two-way activity sync + 7-day planned workout delivery (Official Cloud also pushes confirmed workouts automatically to Wahoo, COROS, Suunto, and Apple Watch WorkoutKit).
  - **Apple Health**: synced via the TrainingLoad.ai iOS app (`health:read` is off by default and requires explicit opt-in).
  - **Strava**: completed activity sync only (TrainingLoad.ai never claims automatic workout delivery to Strava).

### Quick connect

Connect from **Claude Code** in one command:

```bash
claude mcp add --transport http trainingloadai https://api.trainingload.ai/mcp
```

Or hand any MCP-capable client the universal setup prompt at [`https://api.trainingload.ai/mcp/setup.md`](https://api.trainingload.ai/mcp/setup.md), or add the remote HTTP endpoint directly:

```json
{
  "mcpServers": {
    "trainingloadai": {
      "type": "http",
      "url": "https://api.trainingload.ai/mcp"
    }
  }
}
```

### MCP guides by data source & AI client

- **Data sources**: [Garmin MCP](https://www.trainingload.ai/features/mcp/garmin) · [Apple Health MCP](https://www.trainingload.ai/features/mcp/apple-health) · [Intervals.icu MCP](https://www.trainingload.ai/features/mcp/intervals-icu) · [Strava MCP](https://www.trainingload.ai/features/mcp/strava)
- **AI clients**: [Claude](https://www.trainingload.ai/features/mcp/claude) · [Claude Code](https://www.trainingload.ai/features/mcp/claude-code) · [ChatGPT](https://www.trainingload.ai/features/mcp/chatgpt) · [Gemini](https://www.trainingload.ai/features/mcp/gemini) · [Codex](https://www.trainingload.ai/features/mcp/codex) · [Grok](https://www.trainingload.ai/features/mcp/grok) · [Cursor](https://www.trainingload.ai/features/mcp/cursor)
- **Free online tools**: Try our browser-based [FIT/TCX/GPX converter & analyzer and pace calculators](https://www.trainingload.ai/tools) with no account required.

## Product preview

These screens are rendered from the current Self-host Client with deterministic sample data.

![TrainingLoad.ai self-host training dashboard](apps/docs/public/readme/web-home-dark-v2-en.png)

| Training calendar | AI coach |
| --- | --- |
| ![TrainingLoad.ai self-host training calendar](apps/docs/public/readme/web-calendar-dark-v2-en.png) | ![TrainingLoad.ai self-host AI coach](apps/docs/public/readme/web-coach-dark-v2-en.png) |

## Key features

- **Single continuous primary plan on Calendar** — manage running, cycling, swimming, strength, and stretching workouts on one continuous calendar; append official running templates without overwriting existing sessions, mark `REST`/`SICK`/`INJURED`/`VACATION`/`NOTE` Day Markers, and compare planned vs. completed load.
- **Dual-container AI Coach (BYOK)** — use the companion right-hand side panel alongside Calendar or the full `/ai-coach` workspace with OpenAI, DeepSeek, OpenRouter, DashScope, or custom OpenAI-compatible providers. Stage schedule, Day Marker, metric, competition, `athlete.md` memory, and activity proposals in one unified confirmation bar with conflict warnings, and trigger on-demand Activity AI Reviews.
- **24×7 health records and strength exercise library** — review sleep stages, HRV, resting heart rate, stress, Body Battery, SpO2, and steps on `/health` with monthly baseline calibration, and manage standard/custom strength exercises in `/exercise-library`.
- **Activity import, workout editor, and device sync** — upload FIT, TCX, and GPX files, build structured workouts (visual builder or endurance/strength DSL, including cycling dual `power + cadence` targets and swimming pool-length checks), connect Intervals.icu (including 7-day planned-workout sync) and Garmin Personal API on Self-host and Personal Desktop (Official Cloud additionally provides OAuth sync including Strava completed activities and opt-in Apple Health via iOS, plus 6-platform automatic planned-workout push to Garmin, Intervals.icu, Wahoo, COROS, Suunto, and Apple Watch WorkoutKit).
- **Training load and fitness trends** — follow TSS or TRIMP-based load, Intensity Factor, CTL, ATL, TSB, Home PMC/Power/Pace/Heart Rate deep analysis, zones, thresholds, and effective VO2max context.
- **Local data ownership** — on Self-host your training data stays in your own PostgreSQL database and uploaded files stay on your own server; on Personal Desktop everything stays in local PGlite on your machine. You can export or delete account data at any time, with documented backup and restore workflows.
- **Open maps** — Self-host and Personal Desktop include activity route maps (`/map`) powered by MapLibre, with support for OpenFreeMap, OSM-compatible map services, and custom map configurations.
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
| `apps/desktop` | AGPL-3.0 Electron + PGlite Personal Desktop app (no Docker required) |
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

Self-host supports connecting Garmin with a [Garmin Personal API](apps/docs/content/docs/en/self-host/garmin-personal-api.mdx) key. COROS MCP is not enabled on Self-host. Official Cloud adds OAuth device connections (including Garmin Developer API, Strava completed activity sync, and opt-in Apple Health via iOS) and the free remote [TrainingLoad.ai MCP](https://www.trainingload.ai/features/mcp).

- [Architecture and deployment composition](ARCHITECTURE.md)
- [Install and configure self-host](SELF_HOSTING.md)
- [Operate and troubleshoot an instance](SELF_HOST_OPERATIONS.md)
- [Known limitations](SELF_HOST_KNOWN_LIMITATIONS.md)
- [Back up and restore](BACKUP_RESTORE.md)
- [Upgrade and roll back](UPGRADE.md)
- [Get support](SUPPORT.md)

## Desktop application

The AGPL-3.0 Personal Desktop app lives in [`apps/desktop`](apps/desktop/README.md). It packages this same checkout's Next.js Client, NestJS Server, and database migrations with Electron and a local PGlite database — no Docker required. Build with `pnpm desktop:build` and run with `pnpm desktop:start`; see the desktop README for local packaging, data storage, and signed macOS arm64 distribution details.

## Contributing, security, and license

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) before participating. Use [SUPPORT.md](SUPPORT.md) for product and deployment questions. Report vulnerabilities through the private process in [SECURITY.md](SECURITY.md), never through a public issue.

TrainingLoad.ai public code is licensed under [AGPL-3.0-only](LICENSE). External contributions are accepted under the same license. A separate written agreement is required before a contribution can be used under a separate commercial license.
