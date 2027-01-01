# Cloud release notes

<!--
Add a section at the top for each new Cloud production release.
Use a level-two heading with the production date (YYYY-MM-DD).
Under each date, use level-three headings for language tags (such as en and zh-Hans).
Write short paragraphs or flat bullet lists about user-visible changes.
-->

## 2027-01-01

### en

Version 1.4.20.

- **Unified 3-Step Onboarding & Desktop OAuth.** Introduced a streamlined 3-step data-first onboarding flow so new athletes can connect devices and sync initial training history faster (including first-time **Intervals.icu** sync), alongside a smoother OAuth authorization popup experience on Desktop.
- **Smarter AI Coach & Today Suggestion Context.** **Today Suggestion** now incorporates recent conversation turns and short-term training context to avoid repetitive follow-up questions; **AI Coach** adds objective activity intensity facts for deeper analysis, strengthens multilingual reply consistency with inline calendar weekday labels, and improves race-goal proposal validation and updates.
- **Pace Zone Distribution, Overview Tables & UI Polish.** Restored the pace zone intensity distribution bar with clearer threshold basis and maximum heart-rate reference, upgraded the desktop **Overview** curve modal into a clean data table view, and polished **AI Coach** cards, sidebar footer alignment, toolbar layouts, mobile overview curves, and the calendar editor.

### zh-Hans

1.4.20 版本更新。

- **全新三步数据优先引导与桌面端 OAuth 弹窗。** 推出精简的三步数据优先引导流程，帮助新用户更快连接设备并同步初始训练数据（含 **Intervals.icu** 首次同步），同时为桌面端带来更顺畅的 OAuth 授权弹窗体验。
- **AI 教练上下文记忆与客观强度分析升级。** **今日建议**现已结合近期对话内容与短期训练背景，避免重复追问；**AI 教练**新增客观活动强度事实参考，强化多语言回复一致性与日历日期星期标注，并优化竞赛目标建议的校验与更新体验。
- **配速区间分布、概览曲线表格与交互细节打磨。** 恢复配速区间强度分布条并清晰展示阈值依据与最大心率参考，桌面端**概览**曲线弹窗升级为清晰的数据表格视图，同时打磨教练卡片、侧边栏底部对齐、工具栏布局、移动端概览曲线与日历编辑器体验。

## 2026-12-31

### en

Version 1.4.19.

- **Upgraded Competition Coach Assessment.** Refreshed **Trainingload.ai Coach Assessment** for target races with direct, coach-style guidance covering finish feasibility, phase training priorities, and pre-race pacing focus—including clearer fallback summaries—in a cleaner borderless card layout across all 10 locales.
- **Overview Reordering Preview & Improved Chart Readability.** Added an intuitive drag-and-drop card reordering preview on the **Overview** dashboard and refined chart visual hierarchy for easier day-to-day reading.
- **Unified Sensor Signal Cleaning & Faster Fitness Curve Calculation.** Standardized heart-rate and power spike filtering, GPS distance-jump repair, anomalous activity tail trimming, and cadence normalization during import and core analysis so fitness metrics, training load totals, and **AI Coach** insights stay consistent from end to end, while significantly accelerating long-history activity replay and fitness curve recalculation.
- **Activity Feed, Calendar Editing & Account Switching Fixes.** Improved pagination retry and state recovery in the activity feed, fixed calendar race-edit buttons accidentally triggering a save, and ensured local session state is cleanly reset when switching accounts or signing out.

### zh-Hans

1.4.19 版本更新。

- **赛事「Trainingload.ai 教练评估」全面升级。** 为目标赛事带来全新教练口吻评估与更清晰的兜底文案，直给完赛可行性判断、阶段训练重点与赛前节奏建议，并升级为简洁无边框卡片布局，同步覆盖全部 10 种语言。
- **概览页卡片排序预览与图表可读性提升。** **概览**页新增直观的拖拽排序预览体验，并优化图表视觉层次与可读性，让日常训练趋势一目了然。
- **底层运动传感器信号清洗与指标一致性升级。** 在导入与底层分析阶段统一处理心率/功率异常毛刺、GPS 距离跳点、活动尾段异常裁剪与步频规范化，确保体能指标、负荷统计与 **AI 教练**分析全程同源一致；同步大幅提速长历史活动回放与体能曲线计算。
- **活动流分页、日历编辑与账号切换体验修复。** 修复活动列表分页异常时的重试与状态恢复体验，修复日历编辑赛事按钮误触发保存的问题，并完善多账号切换与登出后的本地会话状态清理。

## 2026-12-30

### en

Version 1.4.18.

- **Smarter Local LLM Timeouts & Desktop Environment Configuration.** Raised default local model timeouts to 180 seconds across **AI Coach** and background insights for **Ollama** and local/LAN OpenAI-compatible servers, lifted the 300-second transport ceiling for long local inference, and added signed-outside `userData/.env` plus proxy, custom CA, and timezone forwarding on macOS Desktop without modifying the notarized app bundle.
- **Unified Training Load Terminology & AI Coach Guardrails.** Standardized training load labels and `actualLoadSource` reporting across all 10 locales and documentation, while strengthening **AI Coach** relative-day anchors, missed-workout handling, and load guardrails.
- **Graceful Map Fallback Without WebGL2 & Safer Activity Imports.** Added automatic graceful fallback when a browser lacks WebGL2 so activity pages stay responsive, rejected invalid future-dated activity files before materialization, and hardened the **Combine FIT Files** tool against Safari page translation.
- **Gemini CLI Extensions Manifest.** Added root `gemini-extension.json` manifest support for the **Gemini CLI Extensions Gallery** alongside MCP configuration.

### zh-Hans

1.4.18 版本更新。

- **本地大模型超时优化与桌面端签名外配置支持。** 为 **Ollama** 及本地/局域网 OpenAI 兼容服务将 **AI 教练**与后台洞察的默认超时提升至 180 秒、突破 300 秒传输层上限，并在 macOS 桌面端开放签名包外部的 `userData/.env` 与代理、私有根证书、时区透传配置，全程不破坏应用公证签名。
- **训练负荷术语统一与 AI 教练护栏增强。** 在全部 10 种语言界面与文档中统一训练负荷术语和实际负荷来源展示，同时增强 **AI 教练**相对日期锚点、缺练处理与负荷安全护栏。
- **无 WebGL2 地图优雅降级与活动导入前置保护。** 浏览器不支持 WebGL2 时自动优雅降级以保持活动页流畅可用，导入阶段前置拦截异常未来日期文件，并加固 **合并 FIT 文件**工具在 Safari 网页翻译下的稳定性。
- **支持 Gemini CLI 扩展清单。** 新增仓库根目录 `gemini-extension.json` 清单，便于通过 **Gemini CLI 扩展商店**接入 MCP 能力。

## 2026-12-29

### en

Version 1.4.17.

- **Apple Health Daily & Sleep Metrics Projection.** Enabled **Apple Health** sleep and daily wellness metrics in the unified health timeline alongside **Garmin**, **Intervals.icu**, and manual entries.
- **Consistent Manual Fitness Metric Protection.** Unified all 9 fitness metrics so manually set thresholds remain protected while automatic recommendations stay non-destructive, alongside improved historical FTP drift summaries and preserved `pw_hr` power metrics.
- **Unified Activity Sub-Sport Classification.** Standardized walking, hiking, trail running, and indoor sport labels across **FIT**, **Strava**, **Apple Health**, Insights, and **AI Coach** summaries.
- **Faster, More Reliable AI Coach Knowledge Lookups.** Switched **AI Coach** documentation lookups to direct Markdown reads with section outlines, refreshed 10-locale **MCP** and **Apple Health** guides, and hardened multi-step tool response synthesis.

### zh-Hans

1.4.17 版本更新。

- **Apple Health 每日健康与睡眠指标接入。** 正式启用 **Apple Health** 睡眠与每日健康指标在统一健康时间线中的投影展示，与 **Garmin**、**Intervals.icu** 及手动记录顺畅协同。
- **全量手动体能指标保护与历史分析增强。** 统一全部 9 项体能指标保护策略，确保手动设定的阈值始终受到保护且自动推荐保持非破坏性，同时增强历史 FTP 漂移汇总并完整保留 `pw_hr` 功率指标。
- **活动子运动类型分类全面统一。** 统一步行、徒步、越野跑及室内运动标签在 **FIT**、**Strava**、**Apple Health**、数据洞察与 **AI 教练**摘要中的识别与展示。
- **AI 教练知识检索提速与可靠性加固。** 将 **AI 教练**文档检索切换为带章节大纲的 Markdown 直读模式，同步更新 10 种语言的 **MCP** 与 **Apple Health** 使用指南，并加固多步工具调用的回复综合整理。

## 2026-12-29

### en

Version 1.4.16.

- **Much Faster Documentation Search & Lower Memory Footprint.** Switched documentation search to pre-generated per-locale indexes with on-demand lazy loading and direct file reads for Markdown pages, dramatically speeding up first-search response times while cutting runtime memory usage by over 80%.
- **More Resilient AI Coach Knowledge Lookups.** Added tighter request timeouts and per-turn fallback handling when retrieving documentation inside **AI Coach**, keeping coaching conversations responsive even during upstream hiccups.

### zh-Hans

1.4.16 版本更新。

- **文档搜索大幅提速与更低内存占用。** 文档搜索升级为按语言预生成索引、按需懒加载与 Markdown 页面直读机制，显著加快首次搜索响应速度，同时将运行时内存占用降低 80% 以上。
- **AI 教练知识检索更稳健。** 为 **AI 教练**内置的文档检索补充更紧凑的请求超时控制与单轮回退保护，在遇到上游波动时也能保持教练对话流畅响应。

## 2026-12-28

### en

Version 1.4.15.

- **Automatic GPS & Distance-Jump Repair for Activity Imports.** Enabled automatic speed-calibrated repair of physically impossible GPS and track-mode distance jumps as well as negative distance steps across **FIT**, **GPX**, and **TCX** imports (powered by `trackswap 0.4.0`), smoothing inflated lap and session distances while preserving legitimate tunnel catch-ups and clean recordings (building on automatic cold-start timestamp sanitization).
- **Power & Pace Zone Reliability Fix.** Fixed activity power zone resolution so accounts with FTP or critical power (CP) thresholds reliably display and preserve all power zones when viewing activities, with read-path guards for both power and pace zones.
- **Virtual Activity Timezone & Dual-Recording Deduplication.** Unified read-side timezone handling for virtual activities across calendars, timelines, and analytics so indoor sessions stay on the right local day, normalized indoor and virtual sport classifications, and improved cross-source indoor cycling and dual-recording deduplication.
- **AI Coach Accuracy & Reliability Improvements.** Unified fitness metric formatting, projected training zone previews, and weekly aggregation windows across **AI Coach**, alongside read-tool loop protection and cleaner response synthesis.

### zh-Hans

1.4.15 版本更新。

- **活动导入自动修复 GPS 跳变与距离异常。** 在自动清理冷启动异常时间戳的基础上，默认启用基于速度校准的距离异常自动修复（由 `trackswap 0.4.0` 驱动），自动修正 **FIT**、**GPX** 与 **TCX** 导入中物理上不可能的 GPS/操场模式距离跳变与负距离回退，平滑虚高的分段与总距离，同时完整保留正常隧道补点与干净记录。
- **功率与配速区间可靠性修复。** 修复活动功率区间解析逻辑，确保配置了 FTP 或临界功率（CP）阈值的账号在查看活动时稳定展示并保留全部功率区间，同时为功率与配速区间补充读取路径保护。
- **虚拟活动时区统一与双设备录制去重升级。** 在日历、时间线与训练分析全链路统一虚拟活动的读取侧时区处理，避免室内虚拟训练跨日偏移；规范室内与虚拟运动分类，并升级跨源室内骑行及同源双设备录制去重能力。
- **AI 教练准确度与稳定性提升。** 统一 **AI 教练**中的体能指标格式、预测训练区间预览与周汇总统计窗口，同时增强只读工具调用防循环保护并优化回复综合整理质量。

## 2026-12-28

### en

Version 1.4.14.

- **Automatic Timestamp Sanitization & Duration Repair for Activity Imports.** Upgraded the activity file parser (`trackswap 0.4.0`) to automatically clean up cold-start and unsynced-clock timestamps and repair session and lap durations across **FIT**, **GPX**, and **TCX** imports. Recordings from bike computers and watches that acquire a GPS lock mid-activity now land on the right date with accurate durations, while preserving valid pauses and ultra-endurance rides.
- **Read-Only Distance-Anomaly Diagnostics.** Added non-destructive, read-only distance-anomaly diagnostics during activity file parsing while preserving every device's original recorded distances.

### zh-Hans

1.4.14 版本更新。

- **活动导入自动清理异常时间戳并修复会话与分段时长。** 升级活动文件解析引擎（`trackswap 0.4.0`），在导入 **FIT**、**GPX** 与 **TCX** 文件时自动清理冷启动及未同步时钟产生的异常时间戳，并同步修复会话与分段时长。码表或运动手表在活动中途才完成 GPS 定位时，导入后的训练也能落在正确日期并显示准确时长，同时完整保留正常暂停与超长耐力骑行记录。
- **新增只读距离异常诊断能力。** 在活动文件解析阶段引入非破坏性的只读距离异常诊断能力，同时完整保留运动设备记录的原始距离数据。

## 2026-12-28

### en

Version 1.4.13.

- **New 372-Exercise Strength Library & Animated Demos.** Launched a 372-exercise standard strength library across 10 languages with muscle-group and equipment filters, coaching cues, and personal presets. All 372 exercises include crisp static illustrations, with smooth transparent looping animations for the top 128 core movements (with a minimal play/pause toggle and respect for reduced-motion preferences).
- **Upgraded 20-Muscle Anatomy Diagrams & Split Exercise Preview.** Redesigned front-and-back anatomical line-art diagrams with interactive muscle-tag highlighting. Clicking any exercise in strength logging, calendar workouts, or activity details now opens a clean split preview dialog showing the movement demo alongside its target muscle map.
- **Smoother Strength Logging & Activity Feed Polish.** Streamlined manual strength workout logging (exercises, sets, loads, and effort) with a lightweight desktop time selector, distinct manual-entry vs. file-upload source badges in the activity feed, and an updated kettlebell icon for strength sessions.
- **Clearer Metric Attribution, Virtual Activity Timezones & Garmin Sync Guide.** Fixed virtual indoor activity timezone offsets and predawn day attribution, standardized 10-locale fitness metric source labels and history ordering, cleaned up duplicate daily Apple Health resting heart rate projections, and published a 10-locale Garmin 7-day rolling sync visual guide.
- **New Guides & Reliability Hardening.** Added an English MCP prompt library and Garmin/COROS guides plus 4 Japanese running-pace and FIT-to-CSV guides, alongside memory and reliability hardening for large activity processing and updated email delivery configuration.

### zh-Hans

1.4.13 版本更新。

- **全新 372 个标准力量训练动作库与动图演示。** 上线覆盖 10 种语言的 372 个标准力量动作库，支持按训练部位与器材快速筛选、查看动作要点并管理个人常用预设；全库 372 个动作均配备高清静态插画，其中首期精选 Top 128 个高频核心动作支持顺滑透明循环动图演示（角落提供极简播放/暂停切换，并自动尊重系统减少动态效果偏好）。
- **全新 20 肌群正/背面解剖线稿图与双栏动作预览。** 全面升级肌群分布视觉样式，支持肌群标签与人体解剖图联动高亮；在补录力量训练、日历课表及力量活动详情中点击任意动作，即可打开「左示范、右肌群」双栏弹窗快速核对动作细节。
- **力量训练记录与活动流体验升级。** 优化手动补录力量训练流程（支持快速录入动作、组次、负重与体感），桌面端升级为更轻便的时间下拉选择；活动流清晰区分手动记录与文件上传来源标识，并全面升级力量训练壶铃图标。
- **体能指标溯源、虚拟活动时间与 Garmin 同步说明更清晰。** 修复虚拟室内骑行/跑步活动的时区偏移与凌晨训练归属偏差；统一 10 种语言的体能指标来源标识与历史记录排序，清理 Apple Health 每日静息心率重复记录；同步优化 Garmin 7 天滚动同步状态提示，并上线 10 语种 Garmin 同步指南。
- **新增多语言使用指南与系统稳定性加固。** 上线英文版 MCP 提示词库与 Garmin / COROS 指南页面，以及 4 篇日语配速换算与 FIT 转 CSV 指南；同时加固大活动数据解析与后台任务稳定性，并完善邮件通知发信配置。

## 2026-12-26

### en

Version 1.4.12.

- **More Reliable Fitness Baselines, Pace Zones & Load Estimates.** Hardened automatic max heart rate detection against optical sensor spikes, automatically downgraded outdated auto-estimated VO2max values (older than 120 days) so pace zones fall back cleanly to your current threshold pace or critical speed, and aligned dynamic-zone workout load estimates with the matching physiological benchmark.
- **Smarter AI Coach Planning, Time Awareness & Memory Hygiene.** Unified local date and time-of-day formatting across AI Coach and **Today's Suggestion** so cross-timezone and early-morning/afternoon workouts are always interpreted accurately; kept unconfirmed calendar drafts isolated from daily training suggestions with automatic cleanup of expired drafts; improved multi-edit calendar draft reliability; validated future target race dates across calendar years; and prevented duplicate memory updates on short acknowledgements.
- **Stronger Privacy Consent Controls & Telemetry Isolation.** Enforced immediate opt-out and consent checks across first-party surfaces while keeping session replay disabled and ensuring Desktop and Self-Host deployments keep external telemetry off by default.
- **New English-Only Trust Center, Comparison & MCP Guide.** Published three new English-only pages—the **Trust & Security** center (`/trust`), **WHOOP vs Garmin** comparison (`/blog/whoop-vs-garmin`), and **Best Fitness MCP Servers** guide (`/blog/best-fitness-mcp-servers`).

### zh-Hans

1.4.12 版本更新。

- **体能基准、配速区间与负荷估算更稳健。** 加固自动最大心率识别以过滤光电心率异常尖峰；自动降级超过 120 天的旧版自动估算 VO2max，使配速区间平滑回退至当前阈值配速（TP）或临界速度（CS）；并统一动态区间训练负荷的同源基准估算。
- **AI 教练排课、时间理解与记忆维护全面加固。** 在 AI 教练与**今日建议**全链路统一活动本地日期与时段表达，消除跨时区与早晚时段误判；将未确认日历草稿与今日建议彻底隔离并支持超期未确认草稿自动清理；提升批量日历草稿编辑稳定性；新增跨年目标比赛日期校验；并避免对简短确认回复产生重复记忆写入。
- **隐私同意控制与遥测隔离升级。** 在第一方端严格执行分析同意校验与撤回即时生效，持续关闭会话录屏，并确保桌面端与自托管版默认不开启外部遥测。
- **新增英文信任中心、设备对比与 MCP 指南专题页。** 上线三篇**英文**内容页——**Trust & Security** 信任中心（`/trust`）、**WHOOP vs Garmin** 深度对比（`/blog/whoop-vs-garmin`）与 **Best Fitness MCP Servers** 指南（`/blog/best-fitness-mcp-servers`，仅提供英文页面）。

## 2026-12-25

### en

Version 1.4.11.

- **Automatic athlete memory updates and clearer AI Coach confirmation notices.** Athlete profile details that **AI Coach** records during conversations are now saved automatically instead of waiting for manual confirmation in the pending changes bar (you can still review, edit, or undo them anytime on the **Athlete Memory** page), and legacy pending memory confirmation items are cleaned up automatically. Fixed confirmation error notices in the Web pending changes bar so all 10 supported languages display the actual reason when a confirmation fails instead of misreporting it as a calendar draft error.
- **Chart loading and onboarding unit detection fixes.** Fixed an issue where training charts could fail to load on iOS 16 devices under certain regional settings, and made automatic metric/imperial unit detection during new-user onboarding more reliable.
- **Redesigned FIT File Viewer, Route Terrain Studio, and endurance tool hubs.** Launched a redesigned **FIT File Viewer** on the website along with interactive route terrain visualization (**Route Terrain Studio**), updated topographic page headers, and refreshed endurance tool hubs.
- **New English-only race fueling and physiology calculators.** Published three new English-only calculator pages—the **Carb Loading Calculator**, **Race Weight Calculator**, and **Sweat Rate Calculator**—to help athletes plan race-week fueling and hydration.

### zh-Hans

1.4.11 版本更新。

- **运动员记忆自动维护与 AI 教练确认提示更清晰。** AI 教练在对话中记录的运动员档案更新现已改为自动保存，不再需要每次在「待确认变更」栏中手动确认（仍可随时在**运动员记忆**页查看、修改或撤销），同时自动清理旧版残留的记忆待确认项；修复网页端「待确认变更」栏在确认失败时的错误提示，全部 10 种支持语言均可展示准确原因，不再误报为日历草稿失败。
- **图表加载与新用户引导单位识别优化。** 修复部分地区设置下 iOS 16 设备加载训练图表报错的问题，并提升新用户引导流程中公制/英制单位自动识别的稳定性。
- **官网 FIT 文件查看器、路线地形工作室与耐力工具中心焕新。** 全新改版官网 **FIT 文件查看器**，上线交互式路线地形可视化（**Route Terrain Studio**）、全新地形页头以及焕新的耐力工具中心。
- **新增英文赛事补给与运动生理计算器专题页。** 上线三款**英文**赛事补给与运动生理计算器专题页（**Carb Loading Calculator**、**Race Weight Calculator** 与 **Sweat Rate Calculator**，仅提供英文页面），帮助耐力运动者规划赛前碳水补给、比赛体重与出汗率补液方案。

## 2026-12-25

### en

Version 1.4.10.

- **Redesigned Today’s Suggestion experience.** Rebuilt **Today’s Suggestion** so background syncing, refreshes, or transient errors no longer overwrite your last valid advice with placeholder fallbacks, and updated the card footer and view copy consistently across all 10 languages on the Web client and homepage interactive demo. Added support for user location and weather context (rolled out gradually where enabled), and removed the extra AI consent gate for self-hosted deployments.
- **More reliable free AI workout reviews and calendar confirmations.** Fixed an issue where proxied sessions on the free AI workout review page could fail authorization. Hardened calendar plan draft confirmation during heavy background imports so concurrent updates no longer trigger server errors and surface a clean conflict response instead.
- **Platform sync, Garmin connection, and activity deduplication fixes.** Added automatic retries and clearer guidance across all 10 languages when first-time **Garmin** authorization encounters a temporary permission error. Improved **Strava** and **Intervals.icu** sport type mapping, strengthened **Apple Health** duplicate activity detection, raised the **Intervals.icu** webhook payload limit to 5 MiB to prevent dropped updates, and fixed **Suunto** webhook payload parsing.
- **MCP access protection and operational reliability.** Added rate limiting and automatic cleanup of unused registrations for MCP OAuth dynamic client registration, reduced log noise from unauthenticated `/mcp` discovery probes, and optimized local token verification.

### zh-Hans

1.4.10 版本更新。

- **今日建议体验重构。** 重构**今日建议**生成与刷新机制：后台同步、重新生成或短暂异常不再覆盖你最近一条有效建议，同时统一了网页端与首页交互演示中的单行页脚布局及 10 种语言文案。新增用户位置与天气上下文能力（云端按开关逐步灰度），并为自托管部署移除了多余的 AI 同意确认门禁。
- **免费 AI 运动复盘与日历确认更稳定。** 修复免费 AI 运动复盘页面在代理转发下可能触发授权失败的问题；加固高频数据导入期间的日历计划草稿确认流程，避免并发写入导致服务端报错，改为返回清晰的冲突提示。
- **多平台同步、Garmin 授权与活动去重修复。** 为首次连接 **Garmin** 时偶发的短暂权限错误增加自动退避重试与 10 种语言清晰提示；修正 **Strava** 与 **Intervals.icu** 的运动类型映射，强化 **Apple Health** 同源活动去重；将 **Intervals.icu** Webhook 接收上限提升至 5 MiB 以避免大体积推送被拒，并修复 **Suunto** Webhook 请求体解析问题。
- **MCP 接入防护与运行稳定性优化。** 为 MCP OAuth 动态客户端注册增加限流防护与无用客户端定时清理，降低未认证 `/mcp` 探测请求的日志噪音，并优化本地令牌校验链路。

## 2026-12-23

### en

Version 1.4.9.

- **Clearer MCP authorization and permission review.** Redesigned the MCP authorization consent page and permission controls with permissions organized into clear categories, quick read-only and read-write controls, and automatic dependency handling when enabling write access. A simpler, flatter card layout with in-page scrolling for the permission list keeps key connection details and approve/deny actions visible while you review access.
- **Expanded MCP guides, running pace charts, and Japanese pages.** Added English and Simplified Chinese MCP setup guides for **DeepSeek** and **DeepSeek Harness (DSH)**. Published new English pages covering running time standards (1K, 1.5-mile, 2-mile, 5-mile, and 10-mile), target pace charts (3:15 and 4:30 marathons; 1:30 and 1:40 half marathons), and **COROS** and **Wahoo** MCP guides. Added Japanese localization for five pages—marathon running standards, steps-to-miles calculator, walking and running calorie calculators, and the **Garmin** MCP guide—and corrected the Japanese page title for the running pace calculator.
- **Documentation routing and cloud maintenance reliability.** Fixed a language resolution issue on unprefixed documentation pages (such as `/plan`) and tightened handling of unsupported language paths and unmatched API paths to reduce page errors. Streamlined **Garmin** historical health data checks during cloud upgrade maintenance to skip unrelated historical archives and reduce maintenance processing time.

### zh-Hans

1.4.9 版本更新。

- **MCP 授权确认与权限核对体验升级。** 重新设计 MCP 连接授权确认页面与权限控制界面，按功能分组更清晰地呈现每项授权范围，提供快捷的只读与读写切换，并在开启写入权限时自动处理所需的前置读取权限。同时简化卡片层级并优化权限列表的页内滚动体验，授权前核对权限时头部信息与同意/拒绝按钮始终清晰可见。
- **MCP 接入指南、跑步配速与成绩参考内容扩展。** 新增中英双语的 **DeepSeek** 与 **DeepSeek Harness（DSH）** MCP 接入指南；新增一批英文跑步成绩标准页（1 公里、1.5 英里、2 英里、5 英里、10 英里）、目标配速表（全马 3:15 与 4:30、半马 1:30 与 1:40）以及 **COROS** 与 **Wahoo** MCP 专题指南；新增 5 个页面的日语本地化（马拉松成绩标准、步数换算距离计算器、步行与跑步卡路里计算器及 **Garmin** MCP 指南），并修正日语跑步配速计算器的页面标题。
- **文档站路由与云端维护稳定性优化。** 修复文档站无语言前缀页面（如 `/plan`）的语言解析异常，并规范无效语言路径与未匹配接口路径的处理，减少访问报错。同时优化云端升级维护期间的 **Garmin** 历史健康数据检查流程，跳过无关历史归档扫描，缩短维护处理耗时。

## 2026-12-22

### en

Version 1.4.8.

- **More reliable large history imports with priority for live sync.** Import jobs now run one at a time per account so concurrent imports do not contend with each other. Single-file uploads and routine live platform syncs take priority over background historical archive imports, keeping everyday workouts moving smoothly. **Garmin** historical export archive imports now focus on workout activity files (FIT, GPX, and TCX) and filter out health-only and non-activity files during scanning, while everyday live health sync stays unchanged. Batch progress tracking and completion checks are more accurate, allowing cancelled batches and empty archives with no activities to finish cleanly.
- **Health write and analytics engine stability.** The analytics engine now enforces explicit memory and concurrency limits and releases resources promptly after each run, reducing memory spikes during sustained or frequent analysis. Concurrent health data writes now wait and retry automatically more reliably, with cleaner handling of empty snapshots and redundant file cleanup to reduce write timeouts and transient errors under load.

### zh-Hans

1.4.8 版本更新。

- **大规模历史导入更稳健，实时同步优先。** 同一账户的导入任务改为串行处理，避免并发导入相互抢占冲突。单文件上传与日常实时平台同步优先于后台大批量历史导入执行，日常运动记录不会被大包导入拖慢。**Garmin** 历史导出压缩包导入现在专注于运动活动文件（FIT、GPX、TCX），在扫描阶段直接过滤健康与非活动文件，日常实时健康同步保持不变。导入批次的进度统计与收尾核对也更准确，已取消的批次与不含活动的空压缩包都能干净结束。
- **健康数据写入与数据分析稳定性加固。** 为数据分析引擎设置了明确的内存与并发上限，并在每次处理完成后及时释放资源，降低长时间或高频分析下的内存波动。同时强化了健康数据并发写入的等待与自动重试机制，规范空快照清理与冗余文件回收，显著减少高并发场景下的写入超时与异常。

## 2026-12-21

### en

Version 1.4.7.

- **Rename activities and switch languages.** Rename an activity or restore its original or default title directly on the Web. The API supports both actions through `PATCH /activities/:hashId/title`. Imports preserve custom names, including those from **Intervals.icu**. Default titles now follow your language on the Web, in **AI Coach** and over MCP, even if you imported the activity in another language. For a linked activity with a default title, the workout name appears first and the activity title below it. **Calendar** shows start times to distinguish same-day activities with matching names. The shared `@trainingloadai/shared/activity-title` rules use `titleSource` and `originalTitle`, with a repeatable backfill for older records that preserves your edits.
- **More reliable history imports.** External archive imports queue up to 200 files per transaction to reduce timeouts. Retries skip files already queued. Once scanning and processing finish, you receive at most one completion notification per archive batch. Empty batches stay silent. Cleanup supports bounded batches of remote storage deletions. Import logs redact external source identifiers and selected file and error details.
- **Docs reliability and troubleshooting.** The Docs proxy (`/api/proxy/[...path]`) waits up to 30 seconds for upstream response headers and returns consistent 5xx errors without exposing upstream details. Korean search now caches at most 4,096 normalized terms. Request IDs now propagate across services, and operators can enable structured JSON logs. When PostHog is enabled for Docs, exception reports are redacted before sending.
- **New MCP setup guides.** English pages for **Garmin**, **Apple Health**, **Intervals.icu** and **Strava** explain how to bring each source’s data into an AI conversation. New pages also cover **Claude**, **ChatGPT**, **Grok** and **Cursor**. The existing connection guides are available in English and Chinese. The repository now includes a `server.json` manifest, the official icon and a manual publishing workflow for the **Official MCP Registry**.
- **Faster pull request checks.** Public `core` and `docs` checks now split work across parallel jobs and skip unrelated tasks based on changed files. Both checks still run on every pull request to `main`.

### zh-Hans

1.4.7 版本更新。

- **活动可以改名，默认标题随语言切换。** 在网页端可以直接编辑活动标题，也可以恢复原名或默认标题。开发者可通过 `PATCH /activities/:hashId/title` 完成同样的操作。从 **Intervals.icu** 等平台导入时会保留自定义名称。网页端、**智能教练**和 MCP 现在按当前语言显示默认标题，不再受导入时的语言影响。使用默认标题的活动关联课表后，课表名显示为主标题，活动名显示为副标题。**日历**会为同日重名活动标注开始时间。各端共用 `@trainingloadai/shared/activity-title` 的标题规则，通过 `titleSource` 和 `originalTitle` 记录来源与原名。旧记录的回填工具可重复运行，并保留手动修改的标题。
- **大批量导入历史活动更稳定。** 导入外部归档时，每个事务最多将 200 个文件加入队列，重试时跳过已入队的文件，减少事务超时。扫描和处理全部完成后，每个归档批次至多发送一次完成通知，空批次不发送通知。清理远端存储时支持分批限量删除。导入日志会对外部来源标识及部分文件信息和错误详情脱敏。
- **文档稳定性与故障排查。** 文档代理（`/api/proxy/[...path]`）等待上游响应头的时间上限为 30 秒，统一处理 5xx 错误并隐藏上游错误详情。韩语搜索最多缓存 4,096 条规范化词元。现在支持跨服务透传请求 ID，运维人员可按需启用结构化 JSON 日志。文档站启用 PostHog 时，会在上报异常前对相关信息脱敏。
- **新增 MCP 接入指南。** **Garmin**、**Apple Health**、**Intervals.icu** 和 **Strava** 的英文专题页分别介绍了如何在 AI 对话中使用各平台的训练数据。本次还新增了 **Claude**、**ChatGPT**、**Grok** 和 **Cursor** 的英文专题页。已有的接入文档提供中英文版本。仓库还为 **Official MCP Registry** 新增了 `server.json` 清单、官方图标和手动发布工作流。
- **拉取请求检查提速。** 公共仓库的 `core` 和 `docs` 检查拆分为多个并行任务，根据改动路径跳过无关任务。每个提交到 `main` 的拉取请求仍会运行这两项检查。

## 2026-12-21

### en

Version 1.4.6.

- **Local MCP support for Desktop & Docker Self-host**: Added built-in local MCP support to **Desktop** and **Docker Self-host** instances so you can securely connect external AI tools to inspect training data and preview planned workouts. On Cloud, MCP settings now present clearer structured permission labels for review and hide internal client identifiers.
- **Unified training zones & MCP profile / workout preview fixes**: Fixed an issue where athletes using default training zones were incorrectly reported as missing zones in MCP athlete profiles, and added VO2max and resting heart rate to the profile summary. MCP workout previews now expand live target pace, heart rate, and power ranges from your active training zones. Also unified default swimming pace zones, ensured cycling speed targets display cleanly in `km/h`, added clean empty-state placeholders for pace and power distributions when a period has no activities, clarified the default **AI Coach** model label, and removed outdated placeholder thresholds in the Web app.
- **Self-hosted single-model AI configuration fix**: Fixed a configuration conflict on self-hosted instances when assigning a single model across **LM Studio**, **Ollama**, **Gemini**, **xAI**, or custom OpenAI-compatible endpoints, restoring reliable **AI Coach** replies and background coaching tasks.
- **Cross-source activity merging, loading reliability & cleaner notifications**: Added automatic cross-source merging for truncated outdoor recordings when two sources start within 10 seconds and share a closely matching GPS route prefix, while keeping conservative safeguards against accidental merges. Also fixed occasional cold-start loading failures caused by cached responses, silenced redundant import-complete notifications when a secondary recording is simply linked to an existing activity, and consolidated background **Apple Health** syncs on Cloud into a single batch to prevent notification bursts.
- **Cleaner external workout badges on Web Calendar**: Removed the redundant arrow from external workout icons and moved source badges to the bottom-right corner of **Calendar** workout cards so workout titles have more room and wrap less often.

### zh-Hans

1.4.6 版本更新。

- **桌面端与 Docker 自托管新增本地 MCP 支持**：**桌面端**与 **Docker 自托管**实例正式内置标准 MCP 接入能力，可安全连接外部 AI 工具读取训练数据与预览计划课表；云端同步适配并在设置页优化权限核对体验，改为清晰的结构化权限标签并隐藏内部编号。
- **训练区间全站统一与 MCP 档案/课表预览修复**：修复未手动保存自定义训练区间的用户通过 MCP 查看运动员档案时误报缺少区间的问题，并在档案中补齐最大摄氧量（VO2max）与静息心率展示；MCP 课表预览现在会根据当前生效的训练区间实时展开目标配速、心率与功率范围。同时统一游泳默认配速区间，将骑行速度目标自动按 `km/h` 换算展示，为无活动时间窗补齐配速与功率分布空态占位，明确站内**智能教练**默认模型标注，并清理网页端遗留的占位阈值。
- **自托管单模型与通用 AI 配置冲突修复**：修复自托管实例在使用 **LM Studio**、**Ollama**、**Gemini**、**xAI** 或自定义 OpenAI 兼容接口进行单模型配置时触发配置冲突、导致**智能教练**对话与后台任务受阻的问题。
- **跨源活动合并、页面加载稳定性与通知体验优化**：新增截断子活动跨源自动合并——当不同设备来源的户外记录起点相差不超过 10 秒且 GPS 轨迹前缀高度重合时自动合并，同时保留防误合并的保守护栏；修复冷启动时因缓存响应导致的偶发页面加载失败；静默跳过仅作次要来源关联时的冗余导入完成通知，并在云端将 **Apple Health** 后台同步合并为单批次处理，告别通知刷屏。
- **网页端日历外部课表标记样式优化**：移除外部课表图标上的多余箭头，并将来源徽标移至**日历**课表卡片右下角展示，避免挤压课表标题导致意外换行。

## 2026-12-20

### en

Version 1.4.5.

- **Real-time recording & workout planning polish**: Saving a recorded session now completes right away while detailed analysis finishes in the background, and newly recorded activities can be linked to planned workouts on **Calendar** (including automatic matching) without waiting for analysis to finish. Percentage-based pace and speed targets in structured workouts are now preserved accurately, walking and hiking recordings get proper default sport names, activity headers display the recording device and app source (mobile or watch app), average pace and speed charts stay consistent across views, and **Today's Suggestion** updates immediately after workout changes.
- **Intervals.icu health, race, and calendar sync**: Expanded **Intervals.icu** sync to import body fat percentage, SpO2, respiration rate, and floors climbed, automatically sync A/B/C races and Sick / Injured / Holiday markers into **Calendar**, and map outdoor/indoor FTP and running/swimming threshold paces to the right sport benchmarks.
- **Training history recomputation & stability**: Fixed activity re-analysis around date boundaries so training load and timelines stay aligned across consecutive days, and hardened athlete memory updates, sign-in session handling, and duplicate-save conflict handling.
- **MCP client setup guides & training previews**: Launched dedicated setup pages with interactive training chart previews for **Claude Code**, **Codex**, and **Gemini**, and unified MCP setup steps, prompt examples, and visual previews across all supported languages on the MCP feature page.
- **New endurance calculators, pace charts & running guides**: Added the **Track Split Calculator**, **Rowing Calorie Calculator**, **Hiking Calorie Calculator**, a **3:25 Marathon Pace Chart**, expanded 100K ultra distances in the **Race Pace Conversion Chart**, a **Running Form Drills** guide, and new Japanese marathon pace charts.

### zh-Hans

1.4.5 版本更新。

- **实时记录与计划联动体验升级**：结束 App 实时记录后保存现在会立即返回，详细分析在后台继续完成；分析中的新活动可直接关联**日历**中的计划课表并更早参与自动匹配。同时修复结构化课表中百分比速度/配速目标被意外改写的问题，补齐步行与徒步活动的默认命名，在活动页头清晰展示记录设备与来源（手机或手表端），统一预览、活动摘要与曲线图中的平均配速/速度口径，并确保调整课表后**今日建议**立即刷新。
- **Intervals.icu 健康指标、赛事与日程标记同步增强**：扩展 **Intervals.icu** 健康数据同步，新增体脂率、血氧（SpO2）、呼吸频率与爬楼层数；支持将 **Intervals.icu** 中的 A/B/C 级赛事与生病、受伤、休假日程标记自动同步至**日历**；并修正户外/室内 FTP 优先级与跑步、游泳阈值配速的对应关系。
- **训练记录重算与整体稳定性修复**：修复跨日期边界活动重算时训练负荷与时间线可能不同步的问题，并加固运动员记忆更新、登录状态处理与重复保存时的冲突保护，减少异常报错。
- **MCP 客户端接入指南与交互式图表预览**：新增 **Claude Code**、**Codex** 与 **Gemini** 专属 MCP 接入页面与交互式训练图表预览，并在 MCP 功能页统一各支持语言的接入步骤、提示词示例与图表展示。
- **新增免费耐力计算器、配速表与跑步指南**：上线**田径分段计算器**、**划船机卡路里计算器**、**徒步卡路里计算器**与 **3:25 马拉松配速表**，扩展**比赛配速换算表**至 100 公里超马距离，新增**跑姿训练动作指南**，并面向日语跑者上线全新马拉松配速表页面。

## 2026-12-19

### en

Version 1.4.4.

- **MCP v4 & external AI integration**: Launched MCP v4 with 23 tools and ChatGPT Actions support, unified the MCP client configuration key to `trainingloadai` across all 10 documentation languages, and added workout origin ownership protection to clearly separate Trainingload.ai, external AI, and third-party workout permissions.
- **Intervals.icu inbound workout sync & third-party protection**: Added automatic inbound sync of planned workouts from **Intervals.icu** into **Calendar**, introduced read-only protection and anti-overwrite guards for third-party workouts, and added clear external-source markers on **Calendar**.
- **Overview analytics cards & borderless UI polish**: Upgraded four core deep-analytics card groups on **Overview** (Power Profile, Peak Curves PB comparison, Intensity Zones polarization, and Best Distance deltas) with shared charts, inline tables, and explanation popovers reused in AI Coach, and refined borderless controls on **Account**.
- **AI Coach pace/VO2max accuracy & streaming stability**: Fixed pace zone formatting and metric/imperial unit conversions in AI Coach, corrected pace distribution ordering, honored manual VO2max values with stricter auto-estimation gating, and hardened streaming keepalive, disconnect persistence, and background task validation.
- **Unified Critical Speed (CS) model & swim peak pace fix**: Unified constrained upper-envelope Critical Speed estimation across running, cycling, and swimming, fixed pool swimming peak pace extraction, and added sport-specific anaerobic distance capacity (`D'`) bounds.
- **Website landing page upgrades**: Upgraded the visual design and content across the homepage and core product pages including `/features`, `/features/mcp`, `/ai-coach`, `/training-load`, and `/plan`.
- **China-region Garmin sync & connection reliability**: Improved **Garmin** sync reliability in China and hardened gateway connection timeout protection to reduce peak-hour sync failures.

### zh-Hans

1.4.4 版本更新。

- **MCP v4 与外部 AI 接入升级**：推出 MCP v4（支持 23 项工具与 ChatGPT Actions），将全部 10 语种文档中的 MCP 客户端配置键统一为 `trainingloadai`，并引入训练课程来源归属保护，清晰区分站内课程、外部 AI 课程与第三方课表的读写权限。
- **Intervals.icu 计划课表入站同步与第三方课表保护**：支持从 **Intervals.icu** 自动拉取计划课表至**日历**，新增第三方来源课表的只读保护与防反向覆盖机制，并在**日历**中清晰标注外部来源课表标记。
- **概览分析卡片与无边框界面升级**：升级**概览**页 4 组核心深度分析卡片（功率档案、峰值曲线 PB 对比、强度区间分布与最佳距离对比），统一图表、内联数据表与说明浮层交互并在智能教练中复用同一套视图，同时精修**账户**页无边框控件样式。
- **AI 教练配速/VO2max 准确度与长连接稳定性修复**：修复 AI 教练配速区间展示与公英制单位换算，修正配速分布排序倒置问题，优先尊重手动设置的 VO2max 并收紧自动估算门控；同时加固对话断连持久化、流式保活与后台任务校验稳定性。
- **临界配速（CS）算法统一与游泳配速修复**：统一跑步、骑行与游泳的有约束上包络临界配速（CS）估算算法，修复泳池游泳峰值配速提取异常，并为各运动类型增加更合理的无氧速度储备（D'）边界校验。
- **官网核心产品落地页升级**：升级官网首页以及 `/features`、`/features/mcp`、`/ai-coach`、`/training-load`、`/plan` 等核心产品页的视觉系统与内容呈现。
- **中国区 Garmin 同步稳定性与连接加固**：优化中国区 **Garmin** 同步链路可靠性并加固网关连接超时保护，降低高峰期同步失败率。

## 2026-12-17

### en

Version 1.4.3.

- **Faster Calendar first load**: Eliminated the brief blank pause when opening **Calendar**, showing the schedule layout right away while training load data finishes loading smoothly in the background.
- **Mobile Web experience upgrade**: Upgraded profile editing on phones so height, weight, and fitness metrics save reliably, with scrollable scale pickers for height and weight, live heart rate zone previews when switching models, numbered 1–4 training load priority reordering, and a default pool length setting under **Swimming**. Also improved mobile activity management with instant list updates after deletion and long-press delete confirmation, smoother horizontal tab swiping on **Activity Detail** without jumping back to the top, zoom-free text inputs, clearer duration unit formatting on **Overview**, and dark mode color fixes.
- **Sync and service reliability**: Improved **Garmin** sync and background task reliability, fixed edge cases in cycling fitness and peak pace calculations, and made browsing activities and reviews in the **Public Demo** more stable.
- **3D route & poster studio in FIT File Viewer**: Added an interactive 3D terrain route view and shareable poster studio to the **FIT File Viewer**, with **Indigo Relief** and **Monochrome Ink** visual themes plus a built-in Tour du Mont-Blanc 170K sample route to explore right away.
- **Smarter GPX / TCX to FIT conversion**: Upgraded the **GPX to FIT** and **TCX to FIT** converters to estimate realistic timestamps using grade-adjusted pacing for courses without timestamps, convert files automatically on selection, and open results directly in the 3D **FIT File Viewer**.
- **Upgraded endurance calculators & unified design**: Redesigned the **Running Pace Calculator**, **Race Time Predictor**, and **Lactate Threshold Calculator** (with instant calculations, endurance calibration, and switchable 5-zone / 3-zone views), and unified the look and controls across all 19 free endurance tools.
- **English blog RSS feed**: Added an RSS feed (`/rss.xml`) for the English blog so readers can follow new training guides in their favorite RSS reader.

### zh-Hans

1.4.3 版本更新。

- **日历首屏加载优化**：打开**日历**时立即呈现日程界面，消除加载过渡中的短暂停白，并在后台平滑补全训练负荷数据，首屏打开更快。
- **手机端网页全链路体验升级**：优化移动端**个人资料**体验——个人数据与体能指标现在能稳定保存，新增身高/体重刻度尺与生理指标底部选择器，切换心率模型时可实时预览各区间明细，训练负荷计算优先级支持 1–4 顺序编号与重排，**游泳**页签补齐默认泳池长度设置。同时改进活动管理与浏览体验：删除训练记录后列表即时同步并支持长按确认，**活动详情**页签横滑切换顺畅不跳回顶部，输入框不再触发手机自动放大，并修复了**概览**页时长单位排版与深色模式配色。
- **第三方同步与后台稳定性提升**：提升 **Garmin** 数据同步与后台任务稳定性，修复骑行体能估算与峰值配速计算的边界异常，并提升**公开体验版**浏览活动与查看点评时的稳定性。
- **FIT 文件查看器 3D 地形路线与分享海报工作室**：**FIT 文件查看器**新增交互式 3D 地形路线预览与分享海报生成功能，提供**深蓝山影**与**黑白墨线**双视觉主题，并内置环勃朗峰 170 公里示例赛段方便直接体验。
- **GPX / TCX 转 FIT 工具升级**：支持为无时间戳的路线文件按坡度自动估算配速并补全时间，选择文件后自动完成转换，并可一键直达 **FIT 文件查看器**查看 3D 路线。
- **跑步计算器全面升级与全站工具视觉统一**：全面升级**跑步配速计算器**、**完赛时间预测器**与**乳酸阈值计算器**（支持即时联动计算、耐力校准与 5 区间 / 3 区间切换），并将全站 19 个免费耐力工具统一为清爽一致的界面风格。
- **英文博客支持 RSS 订阅**：英文博客新增 RSS 订阅源（`/rss.xml`），方便在各类 RSS 阅读器中及时跟进最新训练文章。

## 2026-12-15

### en

Version 1.4.2.

- **Calendar, RPE, and AI Coach polish**: Restored the 5-star RPE rating selector on workout and activity detail views, anchored the activity-linking popover cleanly to its trigger, and localized AI Coach change receipts across all 10 supported languages.
- **Richer FIT activity context**: Upgraded FIT file parsing (`trackswap` 0.3.0) to capture workout feel, normalized session RPE, temperature summaries, aerobic and anaerobic training effect, recovery heart rate, and sensor/device metadata—and pass these signals directly into AI Coach activity reviews.
- **PMC chart range**: Unified the Performance Management Chart (PMC) range selector to **7d / 14d / 30d** with **7d** as the default view.
- **Apple Health & sync reliability**: Added daily step deduplication to prevent double-counting, a 90-day resting heart rate historical guardrail, localized throttled sync notices across all 10 languages, and stronger backend sync, baseline calibration, chronological replay, and workout-matching stability.
- **New training calculators and guides**: Published new tools and guides including the Grade Adjusted Pace (GAP) calculator, printable race pace band generator, HRV age chart and baseline comparison, Zone 2 training guide, swimming and stationary bike calorie calculators, Cooper test calculator, 3K and 3-mile running standards, Marathon 2:55 pace chart, and interactive pace and marathon split tables for Japanese and Chinese runners.

### zh-Hans

1.4.2 版本更新。

- **日历、星级 RPE 与智能教练多语言优化**：恢复活动与课表详情中的 5 星 RPE 评分选择器，修复「管理关联」浮层锚点定位，并将智能教练变更回执完整本地化至全部 10 种支持语言。
- **更丰富的 FIT 活动指标与教练上下文**：升级 FIT 解析引擎至 `trackswap` 0.3.0，完整提取体感评分、标准化课次 RPE、温度摘要、有氧/无氧训练效果、恢复心率与心率传感器/设备元数据，并同步注入智能教练复盘上下文。
- **PMC 曲线时间范围统一**：将训练负荷（PMC）曲线时间范围统一为 **7 天 / 14 天 / 30 天**，默认展示 **7 天**视图。
- **Apple Health 与后台同步稳定性**：新增 Apple Health 日步数去重防双算、90 天静息心率历史护栏与 10 语种节流同步提示，并加固同步事务、月度健康基线计算、按时间重放与计划自动匹配稳定性。
- **新增免费训练计算器与指南**：上线坡度调整配速（GAP）计算器、可打印比赛配速手环生成器、HRV 年龄对照与基线对比、Zone 2 训练指南、游泳与动感单车卡路里计算器、库珀测试计算器、3 公里与 3 英里跑步标准、马拉松 2:55 配速表，以及面向日语与中文跑者的交互式配速与马拉松分段表。

## 2026-12-14

### en

Version 1.4.1.

- **Calendar draft saving**: Fixed an issue where older unscheduled workouts left over from previous plans could block saving calendar edits, and made error messages clearer when a change cannot be saved.
- **Public Demo reliability**: Fixed an issue where switching versions or letting a demo session expire could trigger rate limits and stop the Public Demo from loading.

### zh-Hans

1.4.1 版本更新。

- **日历草稿保存修复**：修复早期遗留的未排期旧课表误拦截当前日历修改保存的问题；当某项日程修改无法保存时，界面现在会直接给出更清楚的原因提示。
- **公开体验版加载稳定性**：修复在切换版本或体验凭证过期后，公开体验版可能因触发访问限制而无法正常加载的问题。

## 2026-12-14

### en

Version 1.4.0.

- **Single continuous primary plan on Calendar**: Planning now centers on one continuous plan in **Calendar**, with infinite week scrolling anchored to today, daily status markers (Rest, Sick, Injured, Vacation, and Note), lightweight official running templates, and direct in-calendar editing for endurance, strength, and stretching workouts (including cycling power + cadence targets and swimming pool-length checks).
- **AI Coach side panel and unified confirmation bar**: Open AI Coach in the right-hand side panel alongside **Overview**, **Calendar**, or Activity Detail, or expand into the full-screen workspace. Proposed changes across workouts, day markers, fitness metrics, races, athlete memory, and activity links or deletions now gather in one grouped confirmation bar with conflict warnings and explicit on-screen confirmation. Scheduled background reviews have been retired, and asking about a specific workout happens directly in AI Coach—importing or viewing activities never spends AI credits automatically.
- **Athlete memory controls**: View, edit, or clear your full athlete memory at any time under **Account → Privacy & AI**, and pause AI features immediately with the data-sharing switch. One-click undo receipts for background memory extraction are planned for a follow-up release.
- **Automatic planned workout push across 5 platforms**: Enable planned workout sync in your connection settings to push the upcoming 7-day schedule automatically to **Garmin**, **Intervals.icu**, **Wahoo**, **COROS**, and **Suunto**, with built-in standard Garmin strength exercise mapping and clear sync status labels when a platform only partially supports a workout.
- **24/7 recovery metrics on Overview and Exercise Library**: Track sleep stages, HRV, resting and sleep heart rate, stress, Body Battery, SpO2, and steps directly in **Overview** (with optional monthly resting heart rate and weight baseline calibration), and browse standard exercises or manage custom movements in the Exercise Library.
- **Streamlined Overview workspace**: Web navigation now focuses on three top-level views (**Overview**, **Calendar**, and **Activities**), with training load (PMC), power, pace, and heart rate analysis right on **Overview**, a unified route map page, and a focused Today suggestion card with one-click **Ask Trainingload AI**.

### zh-Hans

1.4.0 版本更新。

- **日历上的单一持续主计划**：训练规划统一收敛到**日历**中的单一持续主计划，支持围绕本周的无限滚动浏览、日历状态标记（休息、生病、受伤、休假、备注）、官方跑步模板轻量追加，以及在日历里直接新建与编辑耐力、力量和拉伸课表（支持骑行功率与踏频双目标，以及游泳泳池长度整数倍校验）。
- **智能教练伴随侧栏与统一确认栏**：在**概览**、**日历**或活动详情页右侧可直接展开智能教练侧栏联动调课，也能一键切换到全屏工作台。课表、日历状态、体能指标、赛事、运动员记忆以及活动关联/删除建议，统一汇总到输入框上方的分组确认栏，提供冲突提醒并仅在界面手动确认后生效。定时后台复盘已下线，想让教练点评某次训练只需在活动详情页右上角打开智能教练直接提问，导入或查看活动不会自动消耗 AI 积分。
- **运动员长期记忆管理**：现在可在**账户 → 隐私与 AI** 中随时查看、编辑或清空全部运动员记忆，关闭 AI 数据授权开关后立刻生效；后台自动提取记忆的一键撤销回执将在后续版本补齐。
- **5 平台计划课表自动推表**：在第三方平台连接设置中开启计划课表同步后，未来 7 天滚动窗口内的课表会自动推送至 **Garmin、Intervals.icu、Wahoo、COROS 与 Suunto**，内置 Garmin 标准力量动作映射，并在平台仅部分支持某节课时给出清晰的状态提示。
- **概览页 24×7 健康恢复与力量动作库**：在**概览**页直接查看睡眠分期、HRV、静息与睡眠心率、压力、Body Battery、血氧与步数，并支持静息心率与体重基线的月度自动校准；同时新增力量动作库，方便浏览标准动作并管理自定义动作。
- **精简后的概览工作台**：网页端主导航收敛为**概览、日历、活动**三项，**概览**页直接整合训练负荷（PMC）、功率、配速与心率分析区，路线页面统一归并到地图页，今日建议卡片保留唯一行动入口「问 Trainingload AI」直接唤起教练侧栏。

## 2026-12-03

### en

Version 1.3.4.

- Sleep summaries now distinguish main sleep, naps and unclassified sleep. Multiple sessions keep separate start and end times while contributing to the day's totals.
- Sleep cards adapt to their width, with a compact clock view or a shared timeline. Three- and seven-day views show stacked sleep stages, recent averages and details for each hovered stage.
- The latest HRV reading is easier to scan, with colours showing its position relative to your personal baseline. Resting heart rate uses a consistent red accent, and metric selection responds correctly when adding cards.
- Strava strength activities can be imported when detailed streams are unavailable, with clearer, translated activity details.
- Coach pages handle missing account names and older calendar drafts more reliably.

### zh-Hans

1.3.4 版本更新。

- 睡眠汇总可以区分主睡眠、小睡和未判定睡眠；多段睡眠分别保留起止时间，并聚合到当天总量中。
- 睡眠卡片会随宽度切换紧凑时钟视图或统一时间轴。近 3 天和近 7 天展示分期堆叠柱图与近期平均，悬停时可查看对应分期的详情。
- HRV 最近读数更清晰，并通过颜色表达相对个人基线的位置；静息心率采用统一的红色强调，添加指标时的切换操作也已修复。
- Strava 力量活动在缺少详细数据流时也可导入，活动详情的内容和翻译更加清晰。
- 教练页面能更稳妥地处理缺失的账号名称和旧版日历草稿。

## 2026-12-02

### en

Version 1.3.3.

- Today's AI training suggestions and background activity reviews follow the requested reply language more consistently.
- Fixed activity uploads to Strava and updates to activity details on Strava.
- Expanded the VDOT reference table, added an FTP quick reference table, and improved calculator links in the training guides. Updated the Runalyze, Intervals.icu and FormBeat comparison guides.
- Directory badges now appear in a compact scrolling strip at the bottom of the homepage.

### zh-Hans

1.3.3 版本更新。

- 今日 AI 训练建议和后台活动复盘会更准确地使用你要求的回复语言。
- 修复了向 Strava 上传活动和更新 Strava 活动信息的问题。
- 扩充了 VDOT 参考表，新增 FTP 快速参考表，并完善训练指南中的计算器入口；更新了 Runalyze、Intervals.icu 和 FormBeat 的对比指南。
- 导航站收录徽章整合为首页底部的紧凑跑马灯。

## 2026-12-01

### en

Version 1.3.2.

- Create training plans through a guided setup with clearer mobile actions. Weekly planning gives more useful feedback when availability, training-day counts or session timing need adjustment.
- The account's Monday/Sunday week setting now applies to calendar previews, Coach's “this week / next week” date ranges and weekly training summaries.
- Coach task routing and guidance for workout and calendar changes have been updated, with clearer feedback for recoverable input errors.
- Activity threshold estimates now feed training-load calculations in the same processing run. Activity overview charts load independently.
- Mobile web has a refreshed Today layout and more compact navigation bars.

### zh-Hans

1.3.2 版本更新。

- 可以通过分步引导创建训练计划，移动端操作也更清晰。逐周排课遇到可用日期、训练天数或课程时长需要调整时，会提供更具体的反馈。
- 账户中的周一／周日周起始设置，现在统一用于日历预览、AI 教练的“本周／下周”日期范围和每周训练汇总。
- 更新了 AI 教练的任务分流，以及课程和日历调整的操作指引；可修正的输入问题会得到更清楚的反馈。
- 活动阈值估计现在会在同一轮处理中用于训练负荷计算。活动概览图表可以分别加载。
- 移动网页更新了今日页面布局，顶部导航栏也更紧凑。

## 2026-11-30

### en

Version 1.3.1.

- Coach now shows training plans as each week is generated. Retrying an interrupted generation preserves successfully generated weeks, the start date and plan targets.
- Calendar adjustments stay in a draft that supports undo and survives reloading. Changes are published only after confirmation; adjustments saved from the Coach sidebar can be assessed and confirmed in the same conversation.
- Plan load charts now include form (TSB) alongside fitness (CTL) and fatigue (ATL). Workout details open in a dialog, and long descriptions show a readable preview with an option to expand.
- Training data views now include an activity feed. Health data views show daily readings and changes from the previous day, with a clearer way to select a date and return to the trend.
- Coach sidebar actions use a consistent floating toolbar at the bottom center. A more compact calendar toolbar and softer chat scroll edges leave more room for the content.
- Answering a Coach question now hides the covered chat input while preserving its draft and layout. Closing the question restores the input, and the original message still offers Continue answering.
- Opening a review or action from a notification now closes both notification dialogs before navigating. Closing only the details returns to the notification list.

### zh-Hans

1.3.1 版本更新。

- AI 教练生成训练计划时，现在可以逐周查看进度。生成中断后重试，会保留已生成的周安排、开始日期和计划目标。
- 日历调整会保留为草稿，支持撤销和重新加载，确认后才更新已发布日程。从教练侧栏保存的调整，可以在原对话中评估和确认。
- 计划负荷图补充了 TSB，与体能（CTL）和疲劳（ATL）一起展示。课程详情改用弹窗，较长的描述可以先看部分内容，再展开全文。
- 训练数据视图增加活动流；健康数据视图展示每日读数及较前一天的变化，可以更清楚地选择日期、返回趋势。
- 教练侧栏的操作按钮统一悬浮在底部居中。日历顶部工具栏更紧凑，对话滚动边缘过渡更柔和，为内容留出更多空间。
- 回答教练问题时，会隐藏被覆盖的聊天输入框，并保留输入草稿和布局。关闭问题后恢复输入框，仍可从原消息处继续回答。
- 从通知打开复盘或其他操作时，会先关闭通知详情和通知列表。只关闭详情时，仍会保留通知列表。

## 2026-11-28

### en

- Move and adjust planned workouts from the calendar. Saved changes stay in place when the calendar reloads.
- Create standalone workouts in Coach and review the phases of a training plan before confirming it.
- Start a training plan directly. Starting a rolling plan preserves workouts you have already saved.
- Running training load can be estimated from pace when body weight is unavailable.

### zh-Hans

- 可以在训练日历里移动和调整计划训练，重新加载日历后仍会保留已保存的改动。
- 可以在 AI 教练里创建独立训练，也可以先查看分阶段的训练计划，再确认。
- 可以直接启动训练计划。启动滚动计划时，已保存的训练会保留。
- 缺少体重记录时，仍可根据跑步配速估算训练负荷。

## 2026-11-20

### en

- If a file download stalls during activity analysis, the analysis now retries automatically so other imported activities can keep processing.

### zh-Hans

- 活动分析遇到文件下载卡住时，现在会自动重试，其他导入活动可以继续处理。

## 2026-11-20

### en

- Fixed an issue that could leave imported Intervals.icu activities stuck during analysis.
- Today’s AI training suggestions now identify the workout already on your schedule or explain why an optional extra session fits today.
- Updated the recovery charts on the web to show the latest daily readings and use consistent date ranges for trends.

### zh-Hans

- 修复了 Intervals.icu 导入的活动可能卡在分析阶段的问题。
- AI 教练推荐今日训练时，会指出对应的已排训练，或解释为什么今天适合安排一堂可选的加练。
- 更新了网页版恢复图表，显示最近的每日读数，并统一趋势的日期范围。

## 2026-11-19

### en

- Continuous training plans can now generate future weeks as your plan progresses.
- The AI coach now checks the selected time window when suggesting a workout for today.
- When creating an extra workout, the AI coach shows a preview for you to confirm before adding it to your schedule.

### zh-Hans

- 持续训练计划现在可以随着训练推进，自动生成后续周的安排。
- AI 教练推荐今日训练时，会检查你选择的可训练时段。
- 用 AI 教练新增一堂训练时，可以先预览内容，确认后再加到日程。
