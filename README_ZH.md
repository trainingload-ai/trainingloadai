<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/client/public/LOGO_DARK.svg">
    <source media="(prefers-color-scheme: light)" srcset="apps/client/public/LOGO_LIGHT.svg">
    <img alt="TrainingLoad.ai" src="apps/client/public/LOGO_LIGHT.svg" width="420">
  </picture>
</p>

<h1 align="center">TrainingLoad.ai — 开源耐力训练平台、AI 教练与免费远程 MCP</h1>

<p align="center">
  <a href="https://mcptry.com/servers/io.github.trainingload-ai/trainingloadai"><img src="https://mcptry.com/badge/io.github.trainingload-ai/trainingloadai" alt="mcptry"></a>
</p>

<p align="center">
  面向跑者、骑手与耐力运动员的开源训练平台与免费远程 MCP 服务 —— 提供官方云服务、Personal 本地桌面版与 Docker 自托管。
</p>

<p align="center">
  <a href="https://www.trainingload.ai">官方云服务</a> ·
  <a href="https://www.trainingload.ai/features/mcp">MCP 服务</a> ·
  <a href="apps/desktop/README.md">Personal 桌面版</a> ·
  <a href="https://www.trainingload.ai/tools">免费工具</a> ·
  <a href="https://www.trainingload.ai/zh/docs">文档</a> ·
  <a href="SELF_HOSTING.md">自托管</a> ·
  <a href="README.md">English</a> ·
  <a href="LICENSE">AGPL-3.0-only</a>
</p>

> [!IMPORTANT]
> 生产环境的 Self-host 安装只使用 GitHub Releases 中与版本号完全一致、经过签名验证的 Docker release bundle。下方源码流程用于功能验收和开发，不应当作生产安装方式。

## TrainingLoad.ai 是什么？

TrainingLoad.ai 是一款**开源耐力训练平台**与 **AI 跑步及骑行教练**，把已经完成的训练转化为可执行的训练上下文。你可以零部署免费起步使用**官方云服务（Official Cloud）**，在个人电脑上免 Docker 运行 **Personal 本地桌面版**（Electron + PGlite），或在自有服务器部署 **Self-host（Docker）** —— 还能通过免费的远程 **TrainingLoad.ai MCP**，将真实训练数据安全接入 **Claude、ChatGPT、Gemini、Codex、Grok 与 Cursor**。

支持导入 FIT、TCX、GPX 文件（也可直接使用免登录的在线 [FIT/TCX/GPX 转换分析工具与配速计算器](https://www.trainingload.ai/tools)），同步主流运动平台，完整追踪配速、心率、功率、路线、24×7 健康数据与 **CTL/ATL/TSB 训练负荷**，并把这些真实证据连接到**日历**上的单一持续主计划中。

TrainingLoad.ai 围绕一个完整训练闭环设计：

**制定计划 → 完成训练 → 分析活动 → 复核训练负荷 → 确认下一步调整**

如果你正在比较 **TrainingPeaks、Intervals.icu 或 Runalyze 的开源替代方案**，TrainingLoad.ai 将跑步与骑行深度分析、PMC 风格 CTL/ATL/TSB 负荷趋势、结构化课表规划、AI 跑步及骑行教练与远程 MCP 连接整合在同一套工作流中。不同运行方式的功能边界有所差异，迁移前请先对比下表并阅读 [Self-host 产品边界](#self-host-产品边界)。

## 选择你的运行方式

| 产品形态 | 官方云服务（Official Cloud） | Personal 本地桌面版 | Self-host（Docker 自托管） |
| --- | --- | --- | --- |
| **适合人群** | 希望零部署开箱即用，体验完整 OAuth 设备同步、6 平台自动推表与远程 MCP 的运动员 | 希望在个人电脑本机运行、**无需 Docker** 的独立用户 | 重视数据自主可控、在自有服务器运行的隐私优先用户与运维者 |
| **运行栈与存储** | 官方托管云端 + iOS/移动端伴侣（[trainingload.ai](https://www.trainingload.ai)） | 本地 **Electron + PGlite** 原生桌面应用（[`apps/desktop`](apps/desktop/README.md)） | **AGPL-3.0** 签名 Docker 发布包，**PostgreSQL** + 本地文件存储（[`SELF_HOSTING.md`](SELF_HOSTING.md)） |
| **价格与协议** | 提供免费起步档位；可选付费升级 | 开源免费（`AGPL-3.0-only`）；数据完全保存在本机 | 开源免费（`AGPL-3.0-only`）；官方遥测固定关闭 |
| **设备同步与推表** | 完整 OAuth 同步（Garmin、Strava、COROS、Intervals.icu、Wahoo、Suunto、Polar，以及通过 TrainingLoad.ai iOS App 同步 Apple Health）+ **6 平台自动推表**（Garmin、Intervals.icu、Wahoo、COROS、Suunto、Apple Watch WorkoutKit）；Strava 同步已完成活动 | 导入 FIT/TCX/GPX，支持 Intervals.icu（含未来 7 天计划课表同步）与 Garmin Personal API | 导入 FIT/TCX/GPX，支持 Intervals.icu（含未来 7 天计划课表同步）与 Garmin Personal API |
| **AI 教练** | 官方托管 AI 跑步与骑行教练 | 双容器 BYOK AI 教练（OpenAI、DeepSeek、OpenRouter、阿里云百炼 DashScope、自定义 OpenAI-compatible） | 双容器 BYOK AI 教练（OpenAI、DeepSeek、OpenRouter、阿里云百炼 DashScope、自定义 OpenAI-compatible） |
| **TrainingLoad.ai MCP** | 内置免费远程 MCP 服务（`https://api.trainingload.ai/mcp`） | 可配合官方云服务使用远程 MCP | 可配合官方云服务使用远程 MCP |

## TrainingLoad.ai MCP

[**TrainingLoad.ai MCP**](https://www.trainingload.ai/features/mcp) 是面向跑者、骑手与耐力运动员的**免费远程 MCP 服务**（`https://api.trainingload.ai/mcp`），基于 **Streamable HTTP + OAuth 2.1 (PKCE)** —— 无需本地脚本，无需手动维护 Token，也不必把手表账号密码交给 AI。

- **默认只读，写表必经确认**：在任意支持 MCP 的客户端里直接读取真实 CTL/ATL/TSB 训练负荷、分段配速、24×7 恢复趋势或规划赛事补给；涉及日历与课表写入时，必须经你显式确认后才保存。
- **平台同步边界说明**：
  - **Garmin 与 Intervals.icu**：支持双向活动同步与未来 7 天计划课表推送（官方云服务同时支持自动推送至 Wahoo、COROS、Suunto 与 Apple Watch WorkoutKit）。
  - **Apple Health**：经由 TrainingLoad.ai iOS App 同步（`health:read` 默认关闭，需用户显式开启授权）。
  - **Strava**：仅同步已完成活动（不虚标向 Strava 自动推表）。

### 快速接入

在 **Claude Code** 中一行命令接入：

```bash
claude mcp add --transport http trainingloadai https://api.trainingload.ai/mcp
```

或者将通用配置引导文档 [`https://api.trainingload.ai/mcp/setup.md`](https://api.trainingload.ai/mcp/setup.md) 直接发给支持 MCP 的客户端，或在客户端配置中填写远程 HTTP 地址：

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

### 按数据源与 AI 客户端查看 MCP 接入指南

- **数据源指南**：[Garmin MCP](https://www.trainingload.ai/features/mcp/garmin) · [Apple Health MCP](https://www.trainingload.ai/features/mcp/apple-health) · [Intervals.icu MCP](https://www.trainingload.ai/features/mcp/intervals-icu) · [Strava MCP](https://www.trainingload.ai/features/mcp/strava)
- **AI 客户端指南**：[Claude](https://www.trainingload.ai/features/mcp/claude) · [Claude Code](https://www.trainingload.ai/features/mcp/claude-code) · [ChatGPT](https://www.trainingload.ai/features/mcp/chatgpt) · [Gemini](https://www.trainingload.ai/features/mcp/gemini) · [Codex](https://www.trainingload.ai/features/mcp/codex) · [Grok](https://www.trainingload.ai/features/mcp/grok) · [Cursor](https://www.trainingload.ai/features/mcp/cursor)
- **免费在线工具**：免注册体验浏览器端 [FIT/TCX/GPX 转换分析器与配速计算工具](https://www.trainingload.ai/tools)。

## 产品预览

以下界面由当前 Self-host Client 使用确定性的示例训练数据渲染。

![TrainingLoad.ai Self-host 训练首页](apps/docs/public/readme/web-home-dark-v2-zh.png)

| 训练日历 | AI 教练 |
| --- | --- |
| ![TrainingLoad.ai Self-host 训练日历](apps/docs/public/readme/web-calendar-dark-v2-zh.png) | ![TrainingLoad.ai Self-host AI 教练](apps/docs/public/readme/web-coach-dark-v2-zh.png) |

## 核心能力

- **日历上的单一持续主计划**：在同一份持续日历中编排跑步、骑行、游泳、力量与拉伸课程；支持从官方跑步模板轻量追加而不覆盖已有安排、使用 `REST`/`SICK`/`INJURED`/`VACATION`/`NOTE` 日历状态标记，并实时对比计划与实际负荷。
- **双容器 AI 教练（BYOK）**：提供与日历联动的桌面右侧伴随侧栏及 `/ai-coach` 沉浸式全页工作台，可接入 OpenAI、DeepSeek、OpenRouter、阿里云百炼（DashScope）和自定义 OpenAI-compatible 服务；所有课表、日历状态、体能指标、赛事、`athlete.md` 记忆与活动提案均收敛至统一确认框并标注冲突提醒，活动 AI 解读支持按需主动触发。
- **24×7 健康记录与力量动作库**：在 `/health` 查看睡眠分期、HRV、静息心率、压力、Body Battery、血氧与步数（含月度静息心率/体重基线自动校准），在 `/exercise-library` 管理标准与自定义力量动作。
- **活动导入、结构化编辑与设备同步**：上传 FIT、TCX、GPX，支持可视化与耐力/力量 DSL 编辑（含骑行 `power + cadence` 双目标与游泳泳池长度校验）；Self-host 与 Personal 桌面版支持 Intervals.icu（含未来 7 天计划课表同步）与 Garmin Personal API，官方云服务另提供 OAuth 同步（含 Strava 已完成活动同步及通过 iOS App 按需授权的 Apple Health）以及 Garmin、Intervals.icu、Wahoo、COROS、Suunto 与 Apple Watch WorkoutKit 6 平台自动推表。
- **训练负荷与状态趋势**：在首页深度分析区追踪基于 TSS 或 TRIMP 的负荷、Intensity Factor、CTL、ATL、TSB、PMC 趋势、功率/配速/心率专项图表、区间阈值与 effective VO2max 上下文。
- **本地数据控制**：Self-host 模式下训练数据存储在你自己的 PostgreSQL 中、上传文件保存在你自己的服务器上；Personal 桌面版所有数据留在本地 PGlite 中。你可以随时导出或删除账号数据，并按文档完成备份与恢复。
- **开放地图**：Self-host 与 Personal 桌面版提供基于 MapLibre 的活动路线地图（`/map`），支持 OpenFreeMap、兼容 OSM 的地图服务以及自定义地图配置。
- **多语言产品与文档**：应用和文档支持多个语言；翻译缺失时使用英文 fallback。

AI 输出属于训练建议，不是医疗诊断。训练指标都是模型，应结合上下文和真实身体感受一起判断。

## 从源码验收 Self-host

需要 Docker Engine 或 Docker Desktop + Compose v2、Node.js 22+、pnpm 9+、2 CPU、2 GiB 内存和至少 5 GiB 可用磁盘。

```bash
corepack enable
pnpm install --frozen-lockfile

# 先检查初始化计划，再生成本地密钥和数据目录。
pnpm self-host -- init --dry-run --json
pnpm self-host -- init --json

# 先检查 Docker 源码构建计划，再构建并启动完整服务。
pnpm self-host -- start --source --dry-run --json
pnpm self-host -- start --source --json
```

打开 [http://localhost:43210](http://localhost:43210)，输入你的名字并完成 onboarding。默认只监听 `127.0.0.1`；如果要远程访问，应自行提供带身份验证的 HTTPS 反向代理。

管理 CLI 会生成三个互相独立的实例密钥，并且不会输出密钥内容。运行栈包含 PostgreSQL、一次性权限初始化、数据库迁移、Server 和 Client；不包含 Docs 或 Caddy。

生产安装使用 [SELF_HOSTING.md](SELF_HOSTING.md) 描述的精确版本 release bundle。CI 会为 `linux/amd64` 和 `linux/arm64` 构建、扫描并签名镜像，bundle 固定每张镜像的 digest。

## Self-host 架构

```mermaid
flowchart LR
    Browser[浏览器] --> Client[Next.js Client 与 BFF]
    Client --> Server[NestJS Server]
    Server --> Database[(PostgreSQL)]
    Server --> Files[本地文件存储]
    Server -. 可选出站请求 .-> AI[Owner 选择的 AI Provider]
    Server -. 可选出站请求 .-> Intervals[Intervals.icu API]
    Server -. 可选出站请求 .-> Garmin[Garmin Personal API]
```

浏览器只访问一个 Client 端口，Server 和 PostgreSQL 留在 Compose 私有网络中。上传文件使用本地存储，通知保留在应用内；AI Provider、Intervals.icu 与 Garmin Personal API 都是可选的出站连接。Self-host 不开启 COROS MCP。

### Self-host 产品边界

| 区域 | Self-host 行为 |
| --- | --- |
| AI | 支持 OpenAI、DeepSeek、OpenRouter、DashScope 和自定义 OpenAI-compatible 服务 |
| 导入 | FIT、TCX、GPX、Intervals.icu 个人 API Key，以及 Garmin Personal API |
| 地图 | MapLibre，可使用 OpenFreeMap、兼容 OSM 的地图服务或自定义地图配置 |
| 存储 | PostgreSQL 与本地上传文件存储 |
| 产品访问 | 核心训练功能与 BYOK AI 可直接使用 |
| 遥测 | 签名 Self-host 配置固定关闭官方遥测 |
| 网络 | 默认只监听本机；远程暴露由部署者承担安全责任 |

决定生产部署拓扑前，请先阅读[已知限制](SELF_HOST_KNOWN_LIMITATIONS.md)。

## 仓库结构

| 路径 | 作用 |
| --- | --- |
| `apps/client` | Next.js 产品界面与同源 BFF |
| `apps/server` | NestJS API、训练领域服务、Worker 与 Self-host 入口 |
| `apps/desktop` | AGPL-3.0 Electron + PGlite Personal 本地桌面端（无需 Docker） |
| `apps/docs` | 产品文档与训练知识站，独立构建 |
| `packages/prisma` | Prisma schema、生成的 Client 与 Self-host migration lineage |
| `packages/messages` | Client 和 Server 词典 |
| `packages/shared` | 共享训练契约、类型与计划模板 |
| `scripts/selfhost` | 安装、生命周期、备份、恢复、诊断与发行验证工具 |
| `docker/selfhost` | 镜像、Compose 与发行流程的机器可读契约 |

## 开发

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm prisma:generate
pnpm boundary:check
pnpm messages:check
pnpm selfhost:inventory:check
pnpm build:selfhost
pnpm test:selfhost

# 重新生成 README 使用的确定性 Self-host 产品截图。
pnpm screenshots:readme
```

文档使用 `pnpm docs:build` 单独构建。运行训练产品不需要启动 Docs。

跨 package 依赖必须通过声明的 package exports 使用，不得依赖未公开的内部路径。

## 文档

Self-host 现已支持通过 [Garmin Personal API](apps/docs/content/docs/zh/self-host/garmin-personal-api.mdx) 连接 Garmin。Self-host 不开启 COROS MCP。官方云服务另行提供 OAuth 设备同步（含 Garmin Developer API、Strava 已完成活动同步及通过 iOS App 按需授权的 Apple Health）与免费远程 [TrainingLoad.ai MCP](https://www.trainingload.ai/features/mcp)。

- [架构与部署组合](ARCHITECTURE.md)
- [安装与配置 Self-host](SELF_HOSTING.md)
- [实例运维与故障处理](SELF_HOST_OPERATIONS.md)
- [已知限制](SELF_HOST_KNOWN_LIMITATIONS.md)
- [备份与恢复](BACKUP_RESTORE.md)
- [升级与回滚](UPGRADE.md)
- [获取支持](SUPPORT.md)

## 桌面应用

AGPL-3.0 Personal 本地桌面端源码位于 [`apps/desktop`](apps/desktop/README.md)，使用同一工作区的 Next.js Client、NestJS Server 与数据库迁移，并内置本地 PGlite 数据库 —— 无需 Docker。执行 `pnpm desktop:build` 构建，`pnpm desktop:start` 启动。本地打包、数据目录与 macOS arm64 签名公证发布流程详见桌面端文档。

## 贡献、安全与许可证

参与项目或提交 Pull Request 前，请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [行为准则](CODE_OF_CONDUCT.md)。产品和部署问题见 [SUPPORT.md](SUPPORT.md)。安全漏洞必须按照 [SECURITY.md](SECURITY.md) 中的私密流程报告，不要发布到公开 Issue。

TrainingLoad.ai 公共代码使用 [AGPL-3.0-only](LICENSE)。外部贡献默认采用相同许可证。任何将外部贡献用于单独商业许可证的行为，都必须事先取得独立书面授权。
