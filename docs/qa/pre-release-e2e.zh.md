# 发版前全模块 E2E 验收手册

本手册面向 **Desktop 桌面端**、**Docker Self-host 自托管版** 以及 **Cloud 托管版** 发版前验收。每次正式发版或合并核心能力改动前，必须执行本套件并确保 100% 通过。

若在发版前 E2E 或日常使用中发现新缺陷，必须按 [E2E Bug 回归台账](./e2e-bug-ledger.zh.md) 登记缺陷、补齐回归用例，再重新跑通全量套件。

---

## 1. 快速运行命令

### A. 零密钥核心全链路（每次发版必跑）

适用于已启动的本地实例（例如 Desktop 开发版 `http://127.0.0.1:43212` 或 Docker Self-host `http://127.0.0.1:43210`）：

```bash
pnpm e2e:prerelease -- --base-url http://127.0.0.1:43212
```

可选参数：

- `--mode desktop|selfhost`：指定运行形态（默认自动按端口/环境推断）；
- `--evidence-dir <dir>`：保存各模块真实截图与 JSON 报告（建议指向 `.scratch/` 或系统临时目录，**禁止提交到 Git**）；
- `--deepseek-key-file <path>`：可选。传入临时 DeepSeek API Key 文件，追加执行真实 AI 教练多轮对话、所有权只读守卫与 AI 计划生成/确认全链路（覆盖 `E2E-REG-006`）；
- `--providers-env-file <path>`：可选。传入含 `INTERVALS_ICU_API_KEY`、`GARMIN_PERSONAL_REGION`、`GARMIN_PERSONAL_API_KEY` 的临时 env 文件，追加执行真实第三方只读拉取与健康恢复数据闭环；
- `--allow-intervals-delivery-write`：可选（仅限测试账号）。与 `--providers-env-file` 同用，追加执行 Intervals.icu 单课推送（`[E2E Test]`）→ `get_delivery_status` 对账 → `apply_delivery(withdraw)` 撤回闭环。

### B. 完整发版前门禁序列

```bash
# 1. 静态、令牌、边界、文案与自托管契约
pnpm precommit:check

# 2. Server 与 Client 核心单测（含本地 MCP 双库与 PGlite 回归）
pnpm test:selfhost

# 3. Desktop 单元测试、打包体积预算（< 280 MiB、zod/hono 单副本）与运行态烟测
pnpm --filter @trainingloadai/desktop test
pnpm --filter @trainingloadai/desktop runtime:prepare
pnpm --filter @trainingloadai/desktop runtime:smoke

# 4. 针对运行中的 Desktop / Docker Self-host 实例执行发版前全模块 E2E
pnpm e2e:prerelease -- --base-url http://127.0.0.1:43212 --mode desktop
```

---

## 2. 覆盖模块与回归用例清单

| 用例 / 模块 | 覆盖内容 | 对应台账 |
| --- | --- | --- |
| **模块 1：初始化与账户** | Owner 初始化/登录、档案与运动阈值校验、`get_athlete_profile` 实测、`/api/v2/home` 零 `sectionErrors` 与零「加载失败」横幅 | `BUG-DESKTOP-007` |
| **模块 2：全格式活动上传与 8 项分析工具** | 真实二进制 `.fit`（含力量训练 `subSport=strengthTraining`、稀疏 >10s 省电骑行功率）+ `.tcx` 上传、力量组次录入、列表/详情/PMC 渲染、公英制 `UNIT_SYSTEM` 大小写联动、`/pace/zones` & `/power/zones` 缺省参数校验、`find_activities` / `inspect_activity`（零原始 GPS 泄漏）/ `analyze_intervals` / `compare_activities` / `get_strength_summary` / `get_personal_bests` / `get_fitness_trends` / `review_training` | `BUG-FIT-011`、`BUG-FIT-012`、`BUG-API-013`、`BUG-UNIT-014`、`UX-ACTIVITY-018` |
| **模块 3：健康与恢复** | `get_health_summary`（含无 `health:read` 权限被 `INSUFFICIENT_SCOPE` 拒绝）与 `get_training_day` | — |
| **模块 4：计划、日历、课表导出与所有权守卫** | 原生 `TRAININGLOADAI` 课 + 比赛 + `POST /workout/export`（`FIT` 枚举归一化）+ `project_training_load` + `preview_workouts` + `apply_calendar_change`（`EXTERNAL_AI`）+ `read_calendar` + `WORKOUT_READ_ONLY_ORIGIN` 拦截 | `BUG-WORKOUT-015` |
| **模块 5：第三方连接与异常容错** | Intervals.icu / Garmin Personal / COROS 弹窗渲染、无效凭据优雅返回 4xx（零 500）、`get_connection_status` 全平台 schema 校验；传入测试凭据时覆盖真实拉取与可选推送/撤回闭环 | `BUG-MCP-005`、`BUG-ARCH-016` |
| **模块 6：运动员记忆与增量事件** | `read_athlete_memory` / `apply_memory_change` / `get_change_status` / 过期 `baseVersion` 乐观锁冲突 / `get_updates` | — |
| **模块 7：本地 MCP 安全、并发、多语言水合、骨架屏与吊销** | `/mcp/setup.md`（本地 URL 与带 AI 品牌）、无 Bearer `401`、仅 Cookie `401`、恶意 `Origin`/`Host` `403`、基础分析越权 `INSUFFICIENT_SCOPE` + 本地 `settingsUrl`、10 并发 MCP 压测与席位回收、700ms 慢网骨架屏不闪「未启用」、AI 教练侧栏打开刷新 `/zh/account` 与德语 `/de/activities` 零 React #418、吊销即时 `401` | `BUG-MCP-001`、`BUG-MCP-002`、`BUG-CLIENT-008`、`UX-MCP-009`、`BUG-CLIENT-017` |
| **模块 8：全异常边界场景** | 损坏 `.fit` 立即落 `DEAD`（无 10 分钟重试卡死）、不支持 `.txt`、空文件上传优雅失败；无效第三方凭据 4xx；未配置 AI Key 时友好引导 | `BUG-IMPORT-010` |
| **可选模块 9：真实 AI 教练与计划闭环** | 传入 `--deepseek-key-file` 时验证 BYOK 脱敏保存、流式对话、`EXTERNAL_AI` 只读守卫与计划草稿审核确认（无 PGlite 死锁） | `BUG-MCP-006` |

---

## 3. 密钥与数据安全红线

1. **严禁提交任何密钥或截图证据到仓库**：临时 Key 文件仅放在 `/tmp`（权限 `600`），验收完成后立刻删除。
2. **脚本输出自动脱敏**：`local-mcp-prerelease-e2e.mjs` 严禁向终端、日志或 JSON 输出任何 API Key 或 PAT 明文，并强制断言 DOM 与输出摘要中不存在任何密钥片段。
3. **测试隔离**：禁止在包含个人正式数据的生产或 Release 桌面库上运行写入测试；Desktop 必须使用独立 `development` profile，Docker Self-host 必须使用独立 `-p` 项目名并在测后 `down -v` 清理。

### E2E-REG-009 慢网水合复测

先准备 Desktop runtime。以下命令分别打开 20 组独立浏览器上下文，覆盖两个设置页。它们按页面统计 React #418、其他页面异常、控制台错误和遥测。校验入口卡片和 MCP 页面最终可用，加载期不误报未启用。保留本地未配置 AI 的 503 控制台记录。

```sh
for delay in 700 1500; do
  DESKTOP_PRERELEASE_E2E=1 DESKTOP_SLOW_ROUNDS=20 DESKTOP_SLOW_DELAY_MS="$delay" \
    node apps/desktop/scripts/smoke-runtime.mjs
done
```

每个页面的 `pageErrors`、`react418` 及 `telemetryRequests` 应为零。检查每轮输出，两个批次都应完成 14 项回归和 23 个 MCP 工具调用。

### Docker Self-host 冒烟回归 E2E-REG-033 至 035

在使用独立临时目录的本地 Docker 环境运行。先确认测试端口空闲，不提供业务实例的环境文件或数据卷。

```sh
node --test scripts/selfhost/smoke-compose.test.mjs
pnpm selfhost:compose-smoke --mode=source --http-port=37706
```

- E2E-REG-033 验证 core-local 关闭地图与遥测，首次启动迁移、API 和页面可用。
- E2E-REG-034 验证运行容器归属于临时实例目录，备份后可以恢复至另一个空实例，业务记录和上传文件均保留。
- E2E-REG-035 验证安全卸载后，使用本地已有镜像重新启动恢复实例，数据仍可读。临时恢复目录的拉取策略只用于冒烟测试。

仅当脚本输出 PASS 且退出码为零时通过。镜像构建失败时，可以用已在本地准备好的同版本镜像复测后三步，单独记录构建缺口。

```sh
pnpm selfhost:compose-smoke --mode=prebuilt --http-port=37706 \
  --migrate-image="$MIGRATE_IMAGE" --server-image="$SERVER_IMAGE" --client-image="$CLIENT_IMAGE"
```

### 隐私、导入与渠道回归 E2E-REG-038 至 042

在独立工作目录中执行。测试仅使用合成数据。浏览器直接加载本地正式构建的 HTML 和静态文件，拦截所有请求，禁止 DNS 解析。关闭自动化浏览器识别仅用于让已安装 SDK 在测试页实际执行。不得替换为真实项目标识。

```sh
NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN=phc_local_ui_only NEXT_PUBLIC_POSTHOG_HOST=/ph NEXT_PUBLIC_TELEMETRY_ENABLED=true NEXT_BUILD_CPUS=3 pnpm docs:build
node scripts/e2e/docs-analytics.mjs
pnpm --dir apps/docs run test marketing-properties.spec.ts posthog-client.spec.ts fit-file-repair/client.interaction.spec.tsx
pnpm --dir apps/server test:core --runInBand user-post-process.worker.spec
pnpm --dir apps/client test:selfhost app-entry-analytics.test.ts
```

- E2E-REG-038 在 www 接受事件后写入旧版拒绝记录并刷新，确认该项目已迁移拒绝，主域页面再次访问也无新请求。其他域或其他项目不得修改该决定。
- E2E-REG-039 用真实 Worker 配合隔离数据库替身执行提交、重试、DEAD。维护修复和来源重建不发布导入结果，通知静默的普通用户导入仍发布一次。重试阶段不发布。
- E2E-REG-040 打开 Trust、条款和 FIT 修复页，各收到一个规范浏览事件。选择错误文件仅收到一次用户来源失败，不能出现文件名、原始 URL 或录屏。
- E2E-REG-041 逐个检查当前应用浏览器分块，包括动态路由占位符的两种编码。新增静态路由须核对源码再登记。拒绝查询、片段、未知目录、目录穿越和异源。
- E2E-REG-042 串联首页、语言首页、受保护路径、登录回跳、首次会话和注册来源构造，保留已审核的渠道及来源，拒绝外站、反斜杠和编码绕过。此用例不创建账号。

### 浏览器存储回归 E2E-REG-047、048

运行 `pnpm --dir apps/docs run test src/lib/browser-consent.spec.ts`，再按 E2E-REG-038 的本地构建命令运行 `node scripts/e2e/docs-analytics.mjs`。只使用合成项目和浏览器拦截，禁止请求真实接口。

- E2E-REG-047 读取授权仍可用时让身份标记写入抛出 QuotaExceededError。撤回时不发送。主动重新同意后连续两次操作仅重置一次，两次均可发送。读取授权抛错时不启动、不发送。
- E2E-REG-048 反转主机和父域同名值的出现顺序，任一拒绝均生效。撤回时间只取最大的正安全整数。写入被拒时保留旧拒绝，不能删除唯一拒绝或主域记录。真实页面在 www 留有主机授权的同时写入本地拒绝并刷新，确认父域已保存拒绝、主机冲突已消除，主域再次导航也无新事件。
