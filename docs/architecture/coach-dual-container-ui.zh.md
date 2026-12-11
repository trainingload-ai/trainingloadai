# AI Coach 双容器交互与确认框规范

本文档定义 Trainingload.ai Web 客户端（`apps/client/src/components/coach-panel/`、`apps/client/src/app/[locale]/(main)/ai-coach/`、`calendar/`、`plans/`）中 **侧栏（Side Panel）** 与 **`/ai-coach` 完整对话流** 的双容器交互契约、紧贴操作区的统一分组确认框 UI 规范、非日历卡片路由/抽屉映射表，以及官方计划模板库的纯轻量导入边界。

## 1. 双容器定位与职责边界

| 维度 | 侧栏容器（Side Panel，`variant="embedded"`） | 完整对话流容器（`/ai-coach`，`variant="page"`） |
| --- | --- | --- |
| **核心定位** | **伴随式工作副驾驶**：挂载在所有业务页右侧，核心价值是**让用户边看着当前业务界面边做调整**；对计划/日历进行常规调课、移动、增删或单日微调时，与日历界面实时联动、即时高亮反馈。 | **沉浸式教练工作台**：独立全页对话体验，适用于长上下文深度复盘、多图表/多活动对照分析及复杂多周专项规划；支持从侧栏一键放大（`/ai-coach?sid=...`）无缝延续同一会话。 |
| **容器尺寸** | 窄容器：默认宽度 `420px`（允许拖拽 `320px～680px`），高度占满视口。 | 宽容器：左侧对话流 + 右侧按需展开的可拖拽多标签详情面板（`CoachConversationLayout` + `CoachPreviewPanel`）。 |
| **状态共享** | 与 `/ai-coach` 共用 `CoachRuntimeProvider`、同一 `sid`、同一份服务端共享待确认队列与 React Query 缓存。 | 同左。 |
| **点击确认框内日历/课表变更行或 `PlanDayViewCard`** | **直接跳转 / 定位到页面日历**：`PlanDayViewCard` 复用 `CoachCourseChangeTarget`，已在 `/calendar` 则原地平滑滚动并脉冲高亮目标日期与课次（不再原地弹 `<Dialog>`；移动端自动收起侧栏）；不在 `/calendar` 则跳转 `/calendar?date=YYYY-MM-DD` 并通过 `coachWorkspaceBridge` 自动定位高亮。 | **紧凑居中 `<Dialog>`（第 2 层）**：弹出日历同款课程审查卡片（`<CalendarWorkoutPreviewDetails>` / `<CalendarWorkoutInspector>` +「打开日历」），不打断对话流；若缺少 `workoutId` 则回退打开右侧日历定位到该日期而不跳离 `/ai-coach`。 |
| **点击 `CoachPublishedCalendarCard` / 课表预览卡** | 携带目标日期（`calendar.initialDate` 或 `date`）先写 `coachWorkspaceBridge.setFocusDate(date)`：已在 `/calendar` 原地滚动高亮，不在 `/calendar` 则跳转 `/calendar?date=YYYY-MM-DD`（窄屏自动收起侧栏）。 | **右侧半屏分屏 Tab（第 1 层）**：在 `CoachPreviewPanel` 打开可编辑日历标签页并定位到目标日期，顶栏统一提供「在完整页面打开」外链。 |
| **点击非日历变更行或非日历卡片** | **直接路由跳转到对应业务页面**（携带 `date`/`from`/`to`/`sport`/`metric`/`eventId`/`zoneTab` 标准参数；桌面端保持侧栏打开以便对照讨论；**窄屏/移动端 `desktop === false` 跳转后自动 `panel.setOpen(false)` 收起侧栏**）。 | **3 层收敛容器**：① 重型视图（活动详情、含 `hashId` 的删除活动预览、大图表与明细表、运动员概览）进右侧 `CoachPreviewPanel` 分屏 Tab 且统一提供「在完整页面打开」；② 中轻量明细（非日历提案 Diff、缺 `hashId` 的删除活动提案、区间对照表 `ProfileZoneRanges`）进紧凑居中 `<Dialog>`（带撤回/外链，不再开空壳 Tab）；③ 流内已完整展示的小卡（`ProfileZones`、`CompetitionEvents`、`MutationAppliedCard`）直接客户端路由跳对应业务页。 |
| **读卡片栅格列数** | **`variant="embedded"` 强制保持 `grid-cols-1` 单列**（即使侧栏拖拽拉宽至 `460px～680px`，也不触发 `@[460px]:grid-cols-2` 挤爆窄卡片）。 | 宽页下允许 `@[460px]:grid-cols-2` 双列展示。 |

## 2. 紧贴操作区的统一分组确认框规范

### 2.1 锚定位置与唯一确认契约
- **垂直锚定位置**：统一挂载在对话流下方、输入框正上方（`CoachComposer` 内输入区域顶部，类似 Cursor/IDE diff bar），侧栏与 `/ai-coach` 保持一致。
- **UI 唯一确认入口**：所有需提交前确认的变更（课表、日历状态标记、核心体能指标与体能评估采纳、赛事、显式记忆更新、活动关联/解绑与活动删除）均只能通过点击确认框的「确认变更」按钮提交，不提供纯文本确认提交路径；流内 `FitnessAssessmentCard` 为纯粹紧凑摘要展示卡，不再渲染重复的「确认采用」按钮。
- **数据源收敛**：`CoachPendingChangesBar.tsx` 已彻底收敛为仅消费 **`PlanCalendarDraft`（课表变更）+ `CoachPendingEntityProposal`（非日历实体提案，`CoachPendingProposalItems.tsx`）** 两大标准数据源，已移除 `IndependentWorkoutDraft` 与历史 `CoachDecision` 的写路径拼装（历史消息只读展示分别保留于 `coach-independent-workout-draft.tsx` 与 `cards/CoachDecisionCard.tsx`）。

### 2.2 单一状态头（消除文案重复与按钮死锁）
折叠/展开控制条**只保留唯一一行状态摘要 + 操作按钮**，严禁在展开列表底部再次渲染 `草稿中已有 N 项变更` 造成上下重复：

| 状态 | 控制条文案 | 操作按钮状态 |
| --- | --- | --- |
| **就绪无冲突（`READY`）** | `[v] 待确认变更 (N)` | `放弃` 可点 ｜ `确认变更` 高亮可点 |
| **就绪含日历冲突（`READY` + `conflicts > 0`）** | `[v] 待确认变更 (N) · 含 K 项冲突`（琥珀点） | `放弃` 可点 ｜ `确认变更` 高亮可点（点击触发冲突 `<AlertDialog>`） |
| **核对中（`ARRANGING` / `CHECKING`）** | `[spinner] 正在核对变更 (N)...` | `放弃` 可点 ｜ `确认变更` 禁用 |
| **存在校验阻塞（`NEEDS_ATTENTION`）** | `[!] 变更需调整`（红色警示） | `放弃` 可点 ｜ `确认变更` 禁用，列表顶部展示阻塞原因 |

> 后端在每次 `plan.calendar_edit(EDIT)` 后自动完成规则校验直接进入 `READY` 或 `NEEDS_ATTENTION`，不再出现滞留 `EDITING` 导致“请确认”与按钮置灰矛盾的状态。

### 2.3 多类型分组展示规则
- **单类别场景**：若当前仅有课表变更（或仅有单一其他类别），直接展示紧凑条目，不额外插入冗余分组头。
- **混合多类别场景**：同一轮对话同时产生多种一级待确认变更时，按固定顺序在同一确认框内分组展示，每组带小标题与计数，整框共享「放弃」与「确认变更」，**每一行均提供行尾 `×` 单项撤回**：
  1. `课表变更`
  2. `日历状态`
  3. `体能指标`
  4. `赛事`
  5. `记忆`（10 语言完整本地化，零英文泄漏）
  6. `活动`（含 `关联` / `解绑` / `删除`）

### 2.4 全宽单列紧凑行布局（彻底废除窄宽双列 `—` 空框）

确认框内部**一律采用全宽单列紧凑行**（禁止在 420px 侧栏触发左右双列网格，禁止为新增/删除项渲染虚线空白框）：

| 分组 | 变更类型 | 徽章 | 单列行展示规范 |
| --- | --- | --- | --- |
| **课表变更** | 新增（`ADD`） | 绿/主色「新增」 | `[新增] 12/12 周六` + 冲突徽章（若有）\n**足底恢复活动** · 拉伸 · 15m |
| | 删除（`DELETE`） | 玫瑰红「删除」 | `[删除] 12/10 周四`\n~~节奏跑 45 分钟~~ · 跑步 · 45m |
| | 改期（`MOVE`） | 蓝色「改期」 | `[改期] 12/09 周三 → 12/12 周六` + 冲突徽章（若有）\n**足底恢复活动** · 拉伸 · 15m |
| | 调整（`UPDATE` / `MOVE+UPDATE`） | 琥珀/紫色「调整」 | `[调整] 12/11 周五`（同步改期则 `12/10 → 12/11`）\n**有氧轻松跑** · `60m → 40m` |
| **日历状态** | 打标 / 修改 / 清除 | 对应状态色 | `[打标] 12/10 – 12/12 · 受伤 · 左膝拉伤` |
| **体能指标** | 新增 / 更新 / 删除 | 琥珀/主色 | `[更新] 骑行 FTP · 240W → 260W（将重算功率区间）` |
| **赛事** | 新增 / 更新 / 取消 / 删除 | 蓝/主色 | `[新增] 上海半程马拉松 · 2027-04-18 · A 级目标赛` |
| **记忆** | 更新 / 遗忘 | 中性/品牌色 | `[更新] 长期约束 · 新增：周二/四/六可练，单次 50 分钟` |
| **活动** | 关联 / 解绑 / 删除 | 绿/蓝/玫瑰红 | `[关联] 阈值巡航间歇 3×10min → 2026-12-08 计划课表` ｜ `[解绑] 滨江轻松跑 ↔ 有氧轻松跑` ｜ `[删除] 2026-12-08 晨跑 8.2 km（不可恢复）` |

- **冲突提示与二次确认弹窗**：命中 `REST`/`SICK`/`INJURED`/`VACATION`/`COMPETITION` 的课表行在行内底部显示琥珀色冲突提示（例：`⚠ 12/12 标记为休息日`）；点击底部「确认变更」时弹出 `<AlertDialog>` 列明全部冲突日期与原因，用户点击「确认并仍要应用」后携带 `conflictAcknowledgement` 一次提交。
- **宽屏双列对比的适用边界**：左右双列 `调整前 | 调整后` 仅用于 `/ai-coach` 宽屏审查弹窗（`>= 640px`）中同时拥有前后版本的 `UPDATE` 项；对 `ADD`/`DELETE` 项始终只渲染有效一侧。

## 3. 非日历卡片与实体变更的双容器路由 / 抽屉契约

`CoachSidePanelRuntime`（`apps/client/src/components/coach-panel/CoachSidePanelRuntime.tsx`，提供 `resolveSidePanelEntityHref` / `resolveSidePanelChartHref` / `resolveSidePanelLocalHref` 及对称 Context Providers）与 `CoachReadViewProvider` / `useCoachReadTabs`（`apps/client/src/app/[locale]/(main)/ai-coach/coach-read-workspace.tsx`）对以下全部非日历卡片与实体提案行提供对称实现（共享 `CoachActivityPreviewContext`、`CoachChartPreviewContext`、`CoachLocalPreviewContext`）：

| 卡片 / 变更类别 | 相关组件 | 侧栏（Side Panel）点击行为（页面跳转） | `/ai-coach` 点击行为（侧面详情抽屉） |
| --- | --- | --- | --- |
| **活动详情卡 / 活动删除行** | `ActivitySummaryCard`、`ActivityRecentCard`、`ActivityDayViewCard`、`CoachDetailLink(activity_detail)`、`ActivityDeleteProposalDrawer` | 跳转 `/activities/${encodeURIComponent(view.hashId)}`（非 `overview` 时保留 `?section=...`；缺 `hashId` 时回退 `/activities`，绝不误跳 `/analysis`）。 | 活动详情与含 `hashId` 的活动删除提案在 `CoachPreviewPanel` 打开分屏 Tab（删除提案顶部保留红色不可逆删除警示横幅 +「在完整页面打开」）；缺 `hashId` 的删除提案打开紧凑 `<Dialog>`。 |
| **训练分析与全指标卡片（`CoachMetricCard`）** | `CoachMetricCard`（6 大骨架：`dual_panel_pmc` / `time_series_metric` / `curve_profile` / `zone_distribution` / `period_comparison` / `kpi_snapshot`，与首页共用 `components/metric-cards/Pure*` 原语）及旧版只读兼容卡（`TrainingVisualizationCard`、`CoachHealthCard`、`PmcRangeCard`） | **直接内联渲染紧凑真图表**（156–210px 高、镜像内嵌 Y 轴、3–4 X 轴刻度、2–3 核心 KPI、强制单列）；点击右上角经 `resolveSidePanelMetricCardHref(deepLink)` 携带 `?from=&to=&sport=&metric=&date=&tab=` 跳转对应业务页（目标页真实消费参数初始化范围与运动筛选；桌面保侧栏、窄屏自动收起）。 | **内联渲染完整真图表**（200–260px 高、最多 4 KPI）；点击右上角在右侧 `CoachPreviewPanel` 展开持久快照大图与可折叠明细表（**0 次 live API 请求**），顶栏提供带完整参数的「在完整页面打开」。 |
| **健康数据卡** | `CoachMetricCard`（7 项 24×7 健康：`sleep`/`hrv`/`restingHeartRate`/`sleepHeartRate`/`stress`/`bodyBattery`/`spo2`/`steps`）及历史兼容 `CoachHealthCard`（已移除内联 `useHealthIntraday` live 请求） | 跳转 `/health?metric=&date=&from=&to=`（`HealthRecordsPage` 自动按参数初始化日期范围并高亮聚焦指标）。 | `CoachPreviewPanel` 直接渲染持久快照详情（0 请求）+「在完整页面打开」。 |
| **体能区间与核心指标** | `ProfileZonesCard`、`ProfileZoneRangesCard`、`FitnessAssessmentCard`、`FitnessMetricProposalDrawer`（确认框「体能指标」行） | `ProfileZonesCard` / 体能指标提案跳转 `/dashboard/fitness-metric`；`ProfileZoneRangesCard` 携带 `?zoneTab=&sport=#zones` 跳转 `/account#zones` 精准定位对应区间 Tab。 | `ProfileZonesCard` 直接客户端路由跳 `/dashboard/fitness-metric`；`ProfileZoneRangesCard` 与 `FitnessMetricProposalDrawer` 打开紧凑居中 `<Dialog>`（带 Tab 切换/撤回与外链），不再开半屏空壳 Tab。 |
| **日历状态标记** | `DayMarkerProposalDrawer`（确认框「日历状态」行） | 通过 `coachWorkspaceBridge.setFocusDate(target.date)` 跳转/定位 `/calendar` 对应日期并高亮。 | 紧凑居中 `<Dialog>` 展示日期上下文、直接撤回按钮与「在完整页面打开」。 |
| **赛事列表与变更** | `CompetitionEventsCard`、`CompetitionProposalDrawer`（确认框「赛事」行） | 跳转 `/competitions`（提案携带 `?eventId=&year=` 高亮滚动定位目标赛事）。 | `CompetitionEventsCard` 直接客户端路由跳 `/competitions`；`CompetitionProposalDrawer` 打开紧凑居中 `<Dialog>`（带撤回与「在完整页面打开」）。 |
| **Athlete Memory** | `AthleteMemoryProposalDrawer`（确认框「记忆」行，位于 `CoachPendingProposalItems.tsx`） | 跳转 `/account/athlete-memory`。 | 紧凑居中 `<Dialog>` 展示 `athlete.md` Diff 预览、直接撤回按钮与「在完整页面打开」。 |
| **活动关联/解绑与二级轻量回执卡** | `ActivityPlanLinkProposalDrawer` / `ActivityPlanUnlinkProposalDrawer`、`MutationAppliedCard`（体重 / 备注 / RPE / 历史活动绑定回执 / 异步 Memory 沉淀） | 活动关联/解绑提案与回执提供实体直达链接跳转 `/activities/:hashId`、`/health?date=`、`/competitions` 等对应页（窄屏自动收起侧栏）。 | `/ai-coach` 中指向 `/activities/:hashId` 的任何入口（`MutationAppliedCard`「查看详情」、活动关联/解绑弹窗「查看活动详情」、Markdown 活动链接）均通过右侧分屏 `CoachPreviewPanel` 打开活动详情 Tab，不跳离 `/ai-coach`；非活动回执继续走客户端路由。 |
| **仪表盘与主计划概览** | `CoachDetailLink(athlete_overview)` / `CoachDetailLink(plan_detail)` | `athlete_overview` 跳 `/dashboard`；`plan_detail` 透传 `startDate` 走 `openCalendarPage(startDate)`（同页 `/calendar` 也可滚动定位，无日期时定位今日）。 | `CoachPreviewPanel` 打开 `AthleteOverview` 或 `MobilePlanDetailSheet` 标签页，顶栏提供「在完整页面打开」。 |

> **出卡克制契约（Card Restraint）**：双用途读工具（`plan.day_view`、`activity.recent`、`activity.day_view`、`pmc.range`、`profile.zones`、`profile.zone_ranges`、`competition.events.list`）后台查数时默认静默不推卡片；仅当用户明确要求查看并由模型显式传入 `presentCard: true`（或 `activity.day_view` 显式指定 `section`）时才渲染前端读卡片，彻底避免排课/调课过程中刷屏。

## 4. 前置表单退场与官方模板纯轻量导入边界

- **前置表单与多计划选择下线**：下线 `/plans/create` 问卷表单页、移动端 `MobileAiPlanCreateSheet` 与四模式 `CreatePlanModeDialog`。所有“AI 安排训练”入口统一直接拉起侧栏或 `/ai-coach` 对话流。
- **官方计划模板库（`/plans/templates/*`）**：保留为**纯轻量导入入口**——用户选定模板与起始日期后，直接将模板课程批量写入当前唯一的激活主计划中，**不做冲突预判、不做复杂校验或 AI 改写**；导入完成后跳转 `/calendar` 展示结果，后续如需个性化微调可直接在右侧栏与教练对话调整。

## 5. 今日建议卡片与唯一「问 Trainingload AI」侧栏唤起规范

- **纯建议卡片 + 唯一行动按钮**：
  - 首页今日建议卡片（Web `HomeSuggestionCardStack`、Mobile `TodayHero` + `buildTodaySuggestionPreview`）仅保留标题、摘要、依据标签与天气归因等必要信息展示；**彻底移除所有杂项意图按钮**（查看计划、创建今日课程、查看活动、导入、连接设置、提醒、评估等）与独立课创建流程。
  - 卡片与详情视图**仅保留唯一行动按钮：「问 Trainingload AI」**（英文 `Ask Trainingload AI`，Web `V2HomePage.todaySuggestionActions.askTrainingloadAi`、Mobile `today.askTrainingloadAi` 及服务端 `todayDelivery.intents.ASK_COACH` 全 10 语言同步）。当 AI 处于不可用状态且无 `primaryIntent` 时隐藏该按钮。
- **Web 桌面端直接唤起右侧侧栏（不跳离首页）**：
  - `CoachPanelProvider.openWithPrompt` 支持 `{ sessionId?, resumeExisting?, todaySuggestionId?, openReason?, intent?, prompt }`；携带 `todaySuggestionId` 时在首条消息中附带标准 `data-coach-user-tool-result`（`client:today_suggestion_context`），由服务端解析当前今日建议上下文。
  - 点击「问 Trainingload AI」先调用 `resolveTodaySuggestionContext(suggestionId)` 获取/复用 `sessionId`，再直接弹出当前页右侧 `CoachSidePanel`（`resumeExisting: true` 时无缝续聊，`false` 时自动带上下文发出首轮引导；若解析不可用则降级带摘要打开侧栏），**不再 `router.push('/ai-coach?...')` 离开首页**。
- **Web 窄屏与 Mobile 对话流**：
  - Web 窄屏通过 `CoachSidePanel` 全屏抽屉承载同一侧栏运行时；Mobile 通过 `useTodaySuggestionIntent` 统一携带 `todaySuggestionId` / `sid` / 上下文草稿打开 `/coach` 对话流。
