<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/client/public/LOGO_DARK.svg">
    <source media="(prefers-color-scheme: light)" srcset="apps/client/public/LOGO_LIGHT.svg">
    <img alt="Trainingload.ai" src="apps/client/public/LOGO_LIGHT.svg" width="420">
  </picture>
</p>

<h1 align="center">Trainingload.ai — 开源训练分析与 AI 教练</h1>

<p align="center">
  面向跑步、骑行与多项目运动员的自托管耐力训练平台。
</p>

<p align="center">
  <a href="https://trainingload.ai">网站</a> ·
  <a href="https://trainingload.ai/zh/docs">文档</a> ·
  <a href="SELF_HOSTING.md">自托管</a> ·
  <a href="README.md">English</a> ·
  <a href="LICENSE">AGPL-3.0-only</a>
</p>

> [!IMPORTANT]
> 生产安装只使用 GitHub Releases 中与版本号完全一致、经过签名验证的 Docker release bundle。下方源码流程用于功能验收和开发，不应当作生产安装方式。

## Trainingload.ai 是什么？

Trainingload.ai 把已经完成的训练转化为可以采取行动的上下文。你可以导入 FIT、TCX、GPX 文件，使用个人 API Key 连接 Intervals.icu 或 Garmin Personal API，查看配速、心率、功率、路线、24×7 健康与训练负荷，再把这些真实证据连接到**日历**上的单一持续主计划中。

此仓库提供一个**开源、自托管的训练应用**。结构化数据保存在你自己的 PostgreSQL 中，上传文件保存在本地，官方遥测默认关闭。AI 教练支持接入 OpenAI、DeepSeek、OpenRouter、阿里云百炼（DashScope）和自定义 OpenAI-compatible 服务，并可配置 API Key、Base URL 和模型。

Trainingload.ai 围绕一个完整训练闭环设计：

**制定计划 → 完成训练 → 分析活动 → 复核训练负荷 → 确认下一步调整**

如果你正在比较 TrainingPeaks、Intervals.icu 或 Runalyze 的开源、自托管替代方案，Trainingload.ai 的重点是把跑步与骑行分析、PMC 训练负荷趋势、训练计划和支持多个 Provider 的 AI 教练放在同一个工作流中。各产品的功能范围并不相同，迁移前请先阅读 [Self-host 产品边界](#self-host-产品边界)。

## 产品预览

以下界面由当前 Self-host Client 使用确定性的示例训练数据渲染。

![Trainingload.ai Self-host 训练首页](apps/docs/public/readme/web-home-dark-v2-zh.png)

| 训练日历 | AI 教练 |
| --- | --- |
| ![Trainingload.ai Self-host 训练日历](apps/docs/public/readme/web-calendar-dark-v2-zh.png) | ![Trainingload.ai Self-host AI 教练](apps/docs/public/readme/web-coach-dark-v2-zh.png) |

## 核心能力

- **日历上的单一持续主计划**：在同一份持续日历中编排跑步、骑行、游泳、力量与拉伸课程；支持从官方跑步模板轻量追加而不覆盖已有安排、使用 `REST`/`SICK`/`INJURED`/`VACATION`/`NOTE` 日历状态标记，并实时对比计划与实际负荷。
- **双容器 AI 教练（BYOK）**：提供与日历联动的桌面右侧伴随侧栏及 `/ai-coach` 沉浸式全页工作台，可接入 OpenAI、DeepSeek、OpenRouter、阿里云百炼（DashScope）和自定义 OpenAI-compatible 服务；所有课表、日历状态、体能指标、赛事、`athlete.md` 记忆与活动提案均收敛至统一确认框并标注冲突提醒，活动 AI 解读支持按需主动触发。
- **24×7 健康记录与力量动作库**：在 `/health` 查看睡眠分期、HRV、静息心率、压力、Body Battery、血氧与步数（含月度静息心率/体重基线自动校准），在 `/exercise-library` 管理标准与自定义力量动作。
- **活动导入、结构化编辑与设备同步**：上传 FIT、TCX、GPX，支持可视化与耐力/力量 DSL 编辑（含骑行 `power + cadence` 双目标与游泳泳池长度校验）；Self-host 支持 Intervals.icu（含未来 7 天计划课表同步）与 Garmin Personal API，云服务另提供 Garmin、Intervals.icu、Wahoo、COROS、Suunto 及 Apple Watch WorkoutKit 6 平台自动推表。
- **训练负荷与状态趋势**：在首页深度分析区追踪基于 TSS 或 TRIMP 的负荷、Intensity Factor、CTL、ATL、TSB、PMC 趋势、功率/配速/心率专项图表、区间阈值与 effective VO2max 上下文。
- **本地数据控制**：训练数据存储在你自己的 PostgreSQL 中，上传文件保存在你自己的服务器上；你可以随时导出或删除账号数据，并按文档完成备份与恢复。
- **开放地图**：Self-host 提供基于 MapLibre 的活动路线地图（`/map`），支持 OpenFreeMap、兼容 OSM 的地图服务以及自定义地图配置。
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

Self-host 现已支持通过 [Garmin Personal API](apps/docs/content/docs/zh/self-host/garmin-personal-api.mdx) 连接 Garmin。Self-host 不开启 COROS MCP。闭源/托管产品另行提供 Garmin Developer API。

- [架构与部署组合](ARCHITECTURE.md)
- [安装与配置 Self-host](SELF_HOSTING.md)
- [实例运维与故障处理](SELF_HOST_OPERATIONS.md)
- [已知限制](SELF_HOST_KNOWN_LIMITATIONS.md)
- [备份与恢复](BACKUP_RESTORE.md)
- [升级与回滚](UPGRADE.md)
- [获取支持](SUPPORT.md)

## 贡献、安全与许可证

参与项目或提交 Pull Request 前，请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [行为准则](CODE_OF_CONDUCT.md)。产品和部署问题见 [SUPPORT.md](SUPPORT.md)。安全漏洞必须按照 [SECURITY.md](SECURITY.md) 中的私密流程报告，不要发布到公开 Issue。

Trainingload.ai 公共代码使用 [AGPL-3.0-only](LICENSE)。外部贡献默认采用相同许可证。任何将外部贡献用于单独商业许可证的行为，都必须事先取得独立书面授权。

## 桌面应用

Electron 桌面端已纳入本仓库，源码位于 [`apps/desktop`](apps/desktop/README.md)，使用同一工作区的前端、后端与数据库迁移。执行 `pnpm desktop:build` 构建，`pnpm desktop:start` 启动。独立打包、数据目录与签名状态见桌面端文档。
