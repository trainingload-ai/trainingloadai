# Trainingload.ai Personal Desktop

The Electron desktop app is part of this AGPL-3.0-only Public repository. It runs the same Next.js Client, NestJS Server, and database migrations as browser Self-host, with a local PGlite database—giving you the complete single primary plan calendar, 24×7 Health Records (`/health`), Exercise Library (`/exercise-library`), and dual-container BYOK AI Coach in a native desktop window. Native windows, menus, credentials, backups, startup UI, and packaging are maintained here.

![Trainingload.ai Personal calendar with the desktop title bar and workspace sidebar](../docs/public/readme/desktop-calendar-en.png)

[View the Simplified Chinese desktop preview](../docs/public/readme/desktop-calendar-zh.png). Both previews use synthetic training data.

## Build and run

Use Node.js 22+ and pnpm 9+. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm desktop:build
pnpm --dir apps/desktop core:check
pnpm desktop:start
```

`desktop:build` generates this checkout's Prisma Client, builds its Self-host server and Next standalone client, and then builds the Electron code and resources. The first command downloads the official Electron runtime; headless CI can set `ELECTRON_SKIP_BINARY_DOWNLOAD=1` when it does not launch Electron.

For an isolated test profile:

```sh
pnpm desktop:start -- --user-data-dir=/absolute/path/to/test-profile
```

Source development uses `Trainingload.ai/development` under the OS application-data directory, with its database under that profile's `data/`. It never reads the release profile's data-directory preference or opens the release database by default. Installed releases retain the existing `Trainingload.ai/user/data` convention. This isolates files without renaming either the release or original Electron OS credential namespace. Older development data is retained in place and is not automatically adopted by the new development profile.

Development, translations, startup theme tokens, server/client entrypoints, and the migration runner all use this repository checkout. There is no external Core checkout, separate version pin, or per-service entry override. Desktop, Client, Server, and database package versions must match the repository version. A business-source fingerprint detects stale builds and generated desktop resources; changes to Client, Server, schema, or shared messages require `pnpm desktop:build` again. Native-only edits need `pnpm --dir apps/desktop build`.

This is the desktop source workflow. It is separate from installing or operating a signed Docker Self-host release bundle; follow the repository Self-host documentation for those instances.

## Package locally

```sh
pnpm --dir apps/desktop test
pnpm --dir apps/desktop runtime:prepare
pnpm --dir apps/desktop runtime:smoke
pnpm --dir apps/desktop pack
pnpm --dir apps/desktop dist:local
# Smaller macOS LZMA DMG; uses the system hdiutil
pnpm --dir apps/desktop dist:mac:dmg
```

Artifacts are written to `apps/desktop/build/release/`. Build on the intended OS and architecture. macOS arm64 has been exercised locally; Windows and Linux installer workflows still need platform acceptance. The local commands above produce unsigned, unnotarized macOS packages. Signing credentials belong in Keychain or release infrastructure, never in this repository.

Unsigned/ad-hoc packaged macOS copies are packaging evidence, not runnable release previews: startup rejects them before opening the release database or requesting its Keychain key. Use `desktop:start` for isolated source development or the Developer ID signed workflow for native acceptance and distribution. This prevents local test packages from taking over the release's credential namespace.

The production graph is collected explicitly, with the same checkout's migration runner and generated Prisma Client. Runtime pruning retains DuckDB, PGlite, geo-tz's default historical data, and image processing. macOS universal native libraries retain only the intended architecture, identical dependency-free libvips assets are shared, and TypeScript/build-only files and dependency release histories are removed. License notices and readmes remain included. Runtime files remain real files rather than ASAR entries. The runtime budget is 280 MiB, with a separate 290 MiB Linux x64 limit for its larger upstream native libraries (CI baseline: 284.4 MiB). Budgets and the relocated smoke test detect dependency growth or missing files. `runtime-size.json` records version, commit, source fingerprint, and sizes; installed apps use bundled files exclusively.

## Signed macOS distribution

The pinned `@electron/osx-sign` 1.3.3 dependency has a pnpm patch that scans entries sequentially. Its upstream recursive parallel scan can exhaust file descriptors on hosted Macs with an unpacked dependency graph. A regression test runs the installed signer against more than 1,500 files with a 64-descriptor limit and checks binary discovery, framework ordering and temporary-file cleanup. Keep the patch until a compatible upstream signer bounds this work.

Install a **Developer ID Application** certificate with its matching private key in the Mac's login Keychain. Apple Development and App Store distribution certificates do not serve this direct-download release workflow. A Developer ID Installer certificate is only needed for a `.pkg`, which this workflow does not produce.

Store notarization authorization locally using `xcrun notarytool store-credentials <profile> --apple-id <account> --team-id <team> --keychain ~/Library/Keychains/login.keychain-db`. Enter the app-specific password only at the secure interactive prompt; never put it in a command argument, shell history, repository, or chat. The account holder completes credential creation and any required agreements. See [Apple's certificate instructions](https://developer.apple.com/help/account/certificates/create-developer-id-certificates) and [notarization documentation](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).

```sh
export APPLE_TEAM_ID="YOURTEAMID"
export APPLE_KEYCHAIN_PROFILE="your-local-notary-profile"
# Optional: APPLE_KEYCHAIN for a non-default login Keychain.
# If several valid certificates match, explicitly set the certificate SHA-1:
# export TRAININGLOAD_MAC_SIGNING_IDENTITY="40_HEXADECIMAL_CHARACTERS"
pnpm desktop:build
pnpm --dir apps/desktop signing:mac:check
pnpm --dir apps/desktop test
pnpm --dir apps/desktop dist:mac:signed
```

Preflight requires exactly one valid Developer ID Application identity for the selected team and working notarization authorization. The release command enables Hardened Runtime, signs nested native code and the application, submits the application to Apple, staples and verifies its ticket, creates the compressed LZMA DMG, signs/notarizes/staples that disk image, and creates a ZIP containing the stapled app. It checks signatures and Gatekeeper and computes checksums after stapling. `--publish never` prevents release publication. Final artifacts and `release.json` appear in a new timestamped `apps/desktop/build/release-signed/` directory only after all checks pass; failed staging and notarization IDs are retained for diagnosis. The local unsigned flow remains available separately.

Desktop Core builds disable Next's disk image and ISR caches and keep a bounded 50 MiB in-memory response cache. This prevents changes to sealed application resources during use; normal browser Self-host builds keep their existing disk-cache behavior. Packaging rejects a client built with the ordinary Self-host cache configuration. The relocated smoke test exercises images and routes and checks that no application files changed.

## GitHub-hosted macOS releases

Ticket stapling and validation retry Apple's connection-loss error (`stapler` exit 68 with `NSURLErrorDomain -1005`) up to three attempts, waiting 10 and 20 seconds. Invalid tickets and other errors fail immediately. These retries never re-sign artifacts or submit another notarization request.

`Desktop macOS verification` builds, tests, smoke-tests and packages arm64 on the standard `macos-15` runner for pull requests. It receives no signing secrets. Existing required `core` and `docs` checks remain unchanged.

`Desktop macOS signed release` is manually dispatched from `main`. It builds and tests before importing credentials, then runs the same signed-release command in a temporary runner Keychain. Only in this enforced CI context, the fresh unlocked Keychain is also made the temporary default for native credential acceptance; cleanup restores both the original default and search list before removing it. Local release checks do not change the user's default Keychain. The `desktop-macos-release` GitHub Environment must have a custom deployment branch rule allowing **only `main`**. Configure these five Environment Secrets, not repository-wide secrets:

| Secret                     | Value                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `DESKTOP_MAC_P12_BASE64`   | Base64 of one encrypted Developer ID Application identity, including its private key |
| `DESKTOP_MAC_P12_PASSWORD` | Password protecting that `.p12` export                                               |
| `DESKTOP_MAC_APPLE_ID`     | Apple developer account email                                                        |
| `DESKTOP_MAC_APP_PASSWORD` | App-specific password for notarization                                               |
| `DESKTOP_MAC_TEAM_ID`      | Team identifier from the Developer ID certificate                                    |

The operator exports only the intended Developer ID Application identity from the login Keychain to a password-protected `.p12` **outside all source repositories**. Keep the private key and passwords out of chat. After the reviewed workflow and helpers are merged into `main`, the operator can configure all five Secrets from their own local terminal:

```sh
bash apps/desktop/scripts/configure-macos-cloud.sh /absolute/path/to/identity.p12 trainingload-ai/trainingloadai
```

This helper checks the public repository, administrator permissions, server-enforced main-only Environment policy and merged workflow before collecting credentials. Password prompts are hidden; credentials go to `gh secret set` through stdin and are encrypted by GitHub CLI. The operator confirms the exact destination before upload. The exported file remains under the operator's control.

In GitHub Actions, choose **Desktop macOS signed release → Run workflow → main**. Successful notarized DMG/ZIP installers, checksums and verification reports are uploaded to a **draft** GitHub Release named `desktop-v<version>`. Existing releases are never overwritten and publication remains a maintainer action. Native installers are not stored as Actions artifacts; only small JSON evidence reports are retained there for one day. Standard hosted macOS compute is free for public repositories; avoid larger runners and monitor independent storage quotas. Certificates are removed and the runner Keychain search list restored in an always-run cleanup step.

Apple submissions are recorded before waiting for a result, so failed or timed-out jobs retain their notarization IDs in the evidence artifact. The workflow does not automatically resubmit queued requests. Cloud builds do not depend on the maintainer's Mac remaining online. This initial workflow produces macOS arm64; Intel and Windows remain separate platform work.

## Native integration and startup

- The product name is Trainingload.ai and the macOS application identifier is `ai.trainingload.personal`. These identities and the data directory are preserved when moving the source into Public.
- The default data directory is `~/Library/Application Support/Trainingload.ai/user/data`. `--user-data-dir` also isolates the default data root. No login item is registered.
- Closing a macOS window hides it; the Dock reopens it. `Cmd+Q` stops child services and closes the database.
- The application menu's Settings entry (`Cmd+,`) opens the existing product Settings page. Data Storage Location is separate and affects the next launch; existing data is retained without automatic movement.
- The title bar shows the current workspace section. Its controls start with the sidebar toggle, followed by Back and Forward. The native Navigation menu offers the same history actions with `Cmd+[` and `Cmd+]`. Open **Calendar** from the 3-item main navigation sidebar (Home, Calendar, Activities) to manage your single primary plan, add endurance/strength/stretching workouts, set Day Markers, or open the companion right-hand **AI Coach** side panel alongside the calendar.
- The native UI uses this Client's supported locales, locale resolver, `NEXT_LOCALE` preference, and shared navigation/settings translations. Desktop-specific strings are in `messages/`, with the same ten locales and build-time key/parameter validation.
- The startup window uses the Client's desktop theme tokens and loading spinner. The existing next-themes preference is cached locally for startup, with a system-theme default and reduced-motion support. It does not add a second theme setting.
- Startup failures display a stable error code and retain existing data. Browser isolation, sandboxing, loopback-only services, and the private internal API credential stay enabled.

## Local AI and timeout overrides

Local Ollama models (`AI_PROVIDER=ollama`) and Self-host local/LAN endpoints (loopback, `host.docker.internal`, RFC1918 private IPv4, private/link-local IPv6, and mDNS `.local` hosts) automatically use local-friendly defaults—including a `180000` ms AI Coach stream idle timeout, `300000` ms background review timeout, `180000` ms today suggestion / plan advice / explainer / competition-impact timeouts, `210000` ms memory extraction lease (`200000` ms judge timeout), and `60000` ms context compression timeout—so consumer hardware works out of the box without relaxing remote cloud provider defaults.

To override AI timeout or runtime tuning settings without modifying files inside the signed application bundle, create a plain `.env` file in the Desktop `userData` directory (next to `desktop-preferences.json`):

- macOS: `~/Library/Application Support/Trainingload.ai/.env`
- Windows: `%APPDATA%\Trainingload.ai\.env`
- Linux: `~/.config/Trainingload.ai/.env`
- Source development or `--user-data-dir`: `<userData>/.env`

Desktop isolates the bundled server from ancestor `.env` files on disk and resolves allowed overrides in three layers (highest priority first):

1. Parent process environment (`process.env`)
2. `userData/.env`
3. Backend built-in defaults

Only these whitelisted variables are accepted from either `process.env` or `userData/.env`, each validated against exact backend bounds:

- Timeout and lease overrides (plain positive integer milliseconds, passed to the server child after bootstrap):
  - `AI_COACH_STREAM_IDLE_TIMEOUT_MS` (`1000`–`3600000`)
  - `AI_COACH_STEP_TIMEOUT_MS` (`1000`–`3600000`)
  - `AI_COACH_TOTAL_TIMEOUT_MS` (`1000`–`3600000`)
  - `AI_COACH_COMPRESS_TIMEOUT_MS` (`1000`–`3600000`)
  - `OLLAMA_STREAM_IDLE_TIMEOUT_MS` (`1000`–`3600000`)
  - `REVIEW_MODEL_CALL_TIMEOUT_MS` (`10000`–`3600000`)
  - `AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS` (`1000`–`3600000`)
  - `AI_TODAY_SUGGESTION_TIMEOUT_MS` (`1000`–`3600000`)
  - `AI_COACH_EXPLAINER_TIMEOUT_MS` (`1000`–`3600000`)
  - `AI_COMPETITION_IMPACT_TIMEOUT_MS` (`1000`–`3600000`)
  - `AI_DOCS_FETCH_TIMEOUT_MS` (`1000`–`30000`)
  - `DEEPSEEK_WEB_TOOL_TIMEOUT_MS` (`1000`–`120000`)
  - `AI_WEB_TOOL_TIMEOUT_MS` (`1000`–`120000`)
  - `MEMORY_EXTRACTION_LEASE_MS` (`30000`–`300000`)
- Runtime tuning overrides (passed to the server child after bootstrap):
  - `AI_COACH_MAX_AGENT_STEPS` (integer `1`–`32`)
  - `AI_COACH_REASONING_EFFORT` (`minimal` | `low` | `medium` | `high`)
  - `LOG_FORMAT` (`pretty` | `json`)
- Process-startup overrides (injected into the `server` child at `fork` time before Node.js, OpenSSL, or `Intl` initialize):
  - `TZ` (valid IANA timezone, e.g. `Asia/Shanghai`, `America/New_York`, `UTC`, `Etc/GMT-8`)
  - `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY` (and lowercase aliases `http_proxy`, `https_proxy`, `all_proxy`, `no_proxy`, normalized to canonical uppercase with `process.env > userData/.env` and uppercase > lowercase precedence; proxy URLs must use `http://`, `https://`, `socks5://`, or `socks5h://` with a valid host, no whitespace/control characters, and no non-root path, query string, or fragment). Whenever any valid proxy is active, Desktop automatically merges `127.0.0.1,localhost,::1,[::1]` into `NO_PROXY` (preserving an explicit `"*"` wildcard as-is) so local Ollama and loopback traffic never route through an external proxy. Desktop injects `NODE_USE_ENV_PROXY=1` on the `server` child only when `HTTP_PROXY` or `HTTPS_PROXY` uses `http://`/`https://` and no effective proxy slot uses `socks5://`/`socks5h://`, preventing Node.js startup crashes while keeping non-HTTP(S) proxy configurations safe.
  - `NODE_EXTRA_CA_CERTS` (local absolute path to an existing, readable regular PEM certificate file up to 5 MiB; symlinks, directories, relative paths, UNC/drive-less paths, oversized files, and missing files are rejected with a sanitized warning without blocking startup)

The retired `COACH_REVIEW_UPSTREAM_TIMEOUT_MS` key is no longer forwarded; if present, Desktop logs a sanitized deprecation warning pointing to `REVIEW_MODEL_CALL_TIMEOUT_MS` without blocking startup or printing any value. Invalid or out-of-range values are ignored and fall back to the next layer. Non-whitelisted keys, symlinks, non-regular files, and `.env` files larger than 64 KiB are rejected safely without blocking startup, and values (including proxy URLs/credentials and certificate contents) are never printed to logs. Whitelisted overrides—including proxy settings, `NODE_EXTRA_CA_CERTS`, `NODE_USE_ENV_PROXY`, and `TZ`—are passed only to the local `server` child process and cannot overwrite Desktop-managed runtime or security keys. The `client` child process receives `NO_PROXY=127.0.0.1,localhost,::1` and `no_proxy=127.0.0.1,localhost,::1` with no proxy or CA variables so local BFF-to-server traffic always stays direct.

Long-running local LLM requests automatically bypass Node.js's default 300-second undici `headersTimeout`/`bodyTimeout`: whenever the effective LLM timeout exceeds `240000` ms (including local Ollama/LAN defaults), outbound LLM clients use a bounded, proxy-aware undici dispatcher with expanded headers/body timeouts, and the local BFF proxy uses a direct loopback undici `Agent` with unlimited headers/body timeouts while keeping cancellation governed by `AbortSignal` and backend deadlines.

## Existing development-profile credentials

Instance secrets are encrypted in the data root's `credential-vault.json` and validated against the database before reuse. Existing owner identity and signing records are retained. Never reset the database or disable encryption to bypass `DESKTOP_INSTANCE_SECRET_MISMATCH`.

An absent vault/value must not access OS secure storage. A new database does not search for credentials in legacy profiles, and an already matching primary vault does not invoke a legacy runtime. The release never tries to decrypt the generic Electron profile with the release's OS key. Denied/unavailable secure storage is reported separately from a readable key that does not match the database; restart/reinstall is not presented as a repair for a credential mismatch.

Existing instance or user records prevent credential regeneration even when no JWT signing-key record exists yet. Without an encrypted database probe, unrelated profile vaults are not imported; only the vault already bound to the data root can be recovered with the explicitly selected original runtime.

An older source preview can have used Electron's original OS credential namespace. When a one-time migration is needed, launch the installed app with the original trusted runtime:

```sh
env -u ELECTRON_RUN_AS_NODE "/path/to/Trainingload.ai.app/Contents/MacOS/Trainingload.ai" \
  "--legacy-electron=/path/to/original/Electron.app/Contents/MacOS/Electron"
```

The helper transfers existing keys only over private IPC. Matching keys are re-encrypted by the current OS store; original files remain and no plaintext export is produced. Later launches use the normal entrypoint.

## Update and release status

The electron-updater adapter checks only when the packaged release contains a configured `resources/app-update.yml`. It does not automatically download, install on quit, accept prereleases, or downgrade. Installation waits for the local services and database to stop. Development previews never contact an update feed.

Use the signed macOS workflow for direct distribution. Before notarization, it launches the actual signed executable in a new temporary profile to create and reopen a synthetic encrypted credential, then checks relocation and a newly signed copy with a changed bundle build version and the same designated requirement. No database, Owner or normal user profile is opened. Native operations have a 30-second timeout: an interactive Keychain prompt fails acceptance instead of waiting for a person. The release report contains only pass/fail check names; no keys or native logs are exported.

A controlled update feed, clean-machine GUI acceptance, and business-data upgrades across actual released versions remain separate release work. The signed credential check covers OS key access, not those broader workflows. Source and unsigned local packaging do not constitute signed-release acceptance.

macOS may still require explicit authorization when migrating a key created by an unsigned/differently signed application, or when the login Keychain is locked. Signing a new release cannot retroactively grant access to the old item's ACL. Do not delete the Keychain item, reset local identity, store keys as plaintext, or allow all applications to bypass this protection. A fresh `--user-data-dir` isolates files but does **not** create a fresh OS Keychain; clean-install acceptance needs a fresh macOS user/runner.
