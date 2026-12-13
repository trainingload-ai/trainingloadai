# AI Coach Prompt、Skills 与变更工具架构

本文档定义 Trainingload.ai Public 核心（`apps/server/src/api/ai/`）中 AI Coach 的 **5 层 Prompt 架构**、精简后的 **Skills 路由边界**、**对话驱动变更工具矩阵**、**分级确认与 UI 唯一确认闭环**，以及 **12 项端到端 Eval 验收基准**。所有针对 AI Coach Prompt 与工具的修改均以本文档为单一事实源。

## 1. 核心产品与领域不变量

1. **单一常驻激活计划（Single Primary Plan）**
   - 每位运动员拥有且仅拥有一个常驻激活主计划（通过 `PlanWriteSupport.getOrCreatePrimaryPlan` 幂等初始化）。
   - 不存在面向用户的 `DRAFT` 计划、`SCHEDULED` 未启动计划、多计划切换、Save/Start 二段式启动或计划外独立课（`IndependentWorkoutDraft`）二分。
   - 所有课程的增、删、改、移、批处理均在主计划的共享工作草稿（`PlanCalendarDraft`）中进行。
2. **默认两周规划窗口与 Append-Only**
   - 规划新课程的默认窗口为 `defaultPlanningWindow`（运动员本地时区当天起至下个完整自然周末，动态 8～14 天）。
   - 默认仅向空档日期 `ADD`，不覆盖或删除已有已发布课表或无关待确认草稿；用户显式指定更长周期或要求重排时按显式指令执行。
3. **Athlete Memory（`athlete.md` 单文档）替代前置问卷**
   - 长期训练背景、每周可用天数、单日时长、运动偏好、器械与伤病约束统一沉淀在单文档 `athlete.md`。
   - 教练先读 `athlete.md` 与结构化业务数据，仅补问真正缺失且影响本次排课的 1～2 项关键事实，不触发静态前置问卷。
   - 事实权威优先级：`本轮用户显式陈述 > 结构化业务数据（Plan / Activity / DayMarkers / Profile） > athlete.md 长期记录`。
4. **日历状态标记（Day Markers）读写闭环**
   - 教练可批量读取 `REST` / `SICK` / `INJURED` / `VACATION` / `NOTE` 与 `CompetitionEvent`，默认排课主动避开冲突日。
   - 教练也可在用户提出诉求时生成 Day Marker 打标/修改提案，经用户点击 UI 确认后生效；**严禁为绕过冲突而擅自静默清除或修改用户标记**。

## 2. 5 层目标 Prompt 架构

```mermaid
flowchart TB
    L0["L0 常驻宪法层（coach.prompt.ts）\n角色 · 语气 · 证据纪律 · 安全红线 · 分级确认总纲 · 仅UI确认按钮铁律 · 技能路由表"]
    L1["L1 单轮实时上下文快照层（Runtime 注入，单份无重复）\n① Athlete Clock（时区 / 今天 / defaultPlanningWindow）\n② Athlete Memory（单份 athlete.md）\n③ Unified Pending Changes（课表草稿 + 指标 / 赛事 / Day Markers / 显式 Memory 提案）\n④ 近期 Day Markers & Competitions 摘要（本周 + 下周）"]
    L2["L2 精简能力域 Skill 层（按需激活，目标单一）\nplan-builder ｜ schedule-management ｜ plan-week-review\nmetric-explainer ｜ fitness-assessment ｜ readiness-check ｜ training-analytics ｜ ..."]
    L3["L3 统一写操作协议层（Unified Mutation Protocol）\n① schedule-mutation.contract.ts（课表与草稿操作）\n② entity-mutation.contract.ts（指标 / 赛事 / Day Markers / 显式 Memory / 活动）"]
    L4["L4 工具 Schema 与结构化反馈层\n直观动作原语 · 完整可读的 summarizeForModel · 自动校验进 READY / NEEDS_ATTENTION"]

    L0 --> L1 --> L2 --> L3 --> L4
```

### 各层职责与反膨胀原则
- **L0（`core/coach.prompt.ts`）**：只放全局不变量（单一主计划、默认两周、分级确认总纲、UI 唯一确认铁律、出卡克制原则）、语气、证据与安全边界及技能路由目录；不堆砌 `plan.calendar_edit` 参数细则。移除 `CARD_NAVIGATION_SKILLS` / `CARD_VISUALIZATION_SKILLS` / `CARD_HEALTH_SKILLS` 白名单割裂，提供覆盖全实体（活动、日历/计划、图表/PMC、健康、区间/指标、赛事、Memory）的统一出卡指引。
- **L1（`core/tool-loop-agent.runtime.ts` + `core/coach-course-change-context.ts`）**：每轮开始前由服务端读取并注入一次实时事实快照（`readCurrentCourseChanges` 仅聚合 `sharedDraft` + `pendingEntityProposals` 与 rollover/timeContext，已彻底清理废弃 `pendingAdditions` / `pendingDecisions` 死字段与重复操作手册）。**严禁重复注入 `athlete.md`**。
- **L2（`core/skills/*.skill.ts`）**：同一时刻最多激活一个技能；技能名与切换过程对运动员不可见。`plan.schedule_view`、`plan.day_view`、`plan.calendar_edit` 已纳入 `CORE_ALWAYS_ON_TOOL_NAMES` 并放宽 `applicableSkills` 锁（含 `readiness-check`），常规对话中可直接查/改课表无需多跑一轮 `skill.activate`；同一句话既要改/删旧课又要排新课时，**在当前技能内用单次 `plan.calendar_edit` 完成混合增删改移，无需在 `plan-builder` 与 `schedule-management` 间反复切换**。`schedule-management` 已补齐 `memory.propose_update` 并移除旧 `plan.by_id`。
- **L3（`core/prompt-contracts/*.contract.ts`）**：跨技能共享的写操作与领域合同，每条规则只写一次：
  - `schedule-mutation.contract.ts`：课表 CRUD 唯一操作细则源，含 4 行极简 CRUD 速查表（已发布课 `workoutId` vs 待新增草稿 `draftItemId` 的增/删/改/移/两课互换/撤回）与**局部改课不丢原结构**护栏（`UPDATE` 前须先从 `plan.schedule_view` 读取原 `text` 与 `notes`，仅改用户要求部分）；
  - `workout-generation.contract.ts`：统一合法 `sportType`（`RUN`/`CYCLING`/`SWIM`/`STRENGTH`/`STRETCHING`/`UNKNOWN`，移除非法 `OTHER`），轻恢复/拉伸/泡沫轴统一归口 `STRETCHING`（对应 Garmin `GENERIC`），力量强制 `STRENGTH` 并优先使用内置标准动作词典与 `kg`/`lb`/`bodyweight`/`open`（避免 `%1RM`）；游泳强制遵循用户默认泳池配置（`defaultSwimPoolLength`/`defaultSwimPoolLengthUnit`，经 `workout.intensity_strategy` 与 L1 事实快照 `Default Swim Pool` 双路透传，除非本轮对话显式换池），`plan.calendar_edit` 显式填入 `poolLength`/`poolLengthUnit`，所有非休息泳步距离必须为该泳池长度的整数倍（如 50m 池严禁 25m/75m）；放通 `CYCLING` 单步 `power + cadence` 双目标，`RUN`/`SWIM` 维持单目标并禁止嵌套 `repeat` 及 `calories`/`cadence` 结束条件；约束展开步数 ≤ 60（硬上限 100）、标题 ≤ 160 字、`notes` 建议 ≤ 800 字。`workout.intensity_strategy` 显式透传 `unitSystem` / `preferredPaceUnit` / `defaultSwimPoolLength` / `defaultSwimPoolLengthUnit` / `swimPoolConfigured` 并对脏配速区间执行生理合理性熔断（`DIRTY_ZONE_CONFIG`）。`workoutGenerator.skill.ts` 与配速优先锚点及默认泳池契约保持一致。
  - `entity-mutation.contract.ts`：明确**复合意图同轮联动**规范——受伤/生病/休假+调课（`calendar.day_markers.propose_update` + `plan.calendar_edit`）、长期作息变更+调课（`memory.propose_update` + `plan.calendar_edit`）、新测阈值+课表适配（`metric.propose_mutation` + `plan.calendar_edit`）均在同一轮调用并统一入分组确认框。
- **L4（`core/tools/*.tool.ts`）**：工具入参贴合模型直觉并收口唯一清晰主路径，`summarizeForModel` 回传人类可读且可唯一定位的字段，硬性不变式由服务端校验而非仅靠 Prompt 约束。`coach-delivery.ts` 已彻底清理废弃多周生成器 `plan_build_schedule` 冲突/失败交付指令。

## 3. 精简后的 Skills 目录与能力边界

### 3.1 聊天可见技能（Catalog Visible）

| Skill 名称 | 定位与职责 | 历史别名兼容 | 关键边界 |
| --- | --- | --- | --- |
| `plan-builder` | 为唯一主计划规划与生成新课程（默认本周余下 + 下个自然周空档 `ADD`）。 | `training-plan-builder`, `build-plan`, `plan-generator` | 优先读取 `athlete.md`、`plan.schedule_view`（含 Day Markers）与现有基线；默认 Append-Only，不建第二计划，不弹前置问卷。 |
| `schedule-management` | 对主计划下任意单节或批量课程执行移动、修改处方、删除、顺延、草稿改期与撤回。 | `plan-followup`, `plan_followup`, `followup-plan`, `training-plan-followup`, `workout-management`, `workout-scheduling`, `workout-editor` | **合并原 `plan-followup` 与 `workout-management`**，消除单一主计划下的单课/整计划路由撕裂。 |
| `plan-week-review` | 统一周/主计划复盘：结合主计划执行、实际周量/负荷/分布、PMC 负荷趋势、长期阶段锚点与恢复状态，给出 KEEP（保持不变）或小幅 ADJUST（草稿提案）的判断。 | `week-review`, `weekly-review`, `training-review`, `weekly-plan-review`, `plan-weekly-review` | **合并原 `week-review` 与 `plan-week-review`**（总聊天可见 Skill 收敛至 9 个），保留双旧名别名兼容，移除 `plan.by_id` 与 `SKIP` 状态。 |
| `fitness-assessment` | 基于有界训练证据估算新的体能阈值，流内渲染纯展示摘要卡 `FitnessAssessmentCard`（无流内确认按钮），同时自动写入底部确认条「体能指标」分组（保留 `proposalDigest` 强校验）。 | — | 与手动改指标（`metric.propose_mutation`）共享底部确认条入口但保持独立来源与强校验路径；测试课预约走 `schedule-management`。 |
| `metric-explainer` | 解释指标定义、个人数值含义与方法学差异，并按 `dataMaturity` / 背景对新手提供 PMC 人话翻译层。 | — | 仅负责解释，不再独占指标写工具权限。 |
| `readiness-check` | 评估当前疲劳、恢复与今日训练适宜性，显式结合 Day Markers（`SICK`/`INJURED`/`REST`）与 KEEP vs 小幅 ADJUST 克制原则。 | — | 单日微调走 `plan.calendar_edit` 草稿确认，不直接落库；移除已废弃 `plan.recent`。 |
| `performance-review` | 评估阶段性与跨季/跨年体能与表现进步（结合 `pmc.range(>365d)` + `bests.summary`）及证据局限。 | — | 数值探索交 `training-analytics`。 |
| `training-analytics` | 量化聚合、趋势图、分布与活动探索可视化。 | — | 遵循可视化卡片展示规范。 |
| `integration-support` | 解释设备与第三方同步状态及支持的下一步。 | — | 本地提交与设备同步分别陈述。 |

### 3.2 服务编排内部技能（`catalogVisible: false`）
- `athlete-state`、`activity-review`、`plan-review-adjustment`、`workout-generator` 仅由服务端按固定工具白名单调用，普通聊天不可激活，换技能不可扩大后台只读权限。
- 活动 AI 解读由用户主动发起。导入、重算和读取详情都不启动生成。普通用户的新请求仍需数据授权和功能权限。平台仅承担同一条已交付结果、训练证据未变化的语言修复。
- 日、周、月报告已停用。`period-review` 保留旧任务定义，不再调度或执行。历史复盘可按用户读取，`/review/schedules` 不再注册，新建 `kind=review` 会话返回 HTTP 410。用户在对话中主动询问本周训练仍可使用 `plan-week-review`，运动员状态变化仍可触发计划判断。

### 3.3 已废弃并退场的旧技能与合同
- 彻底退场技能：`plan-week-planner`、`plan-start`、`plan-day-review`、`plan-cycle-review`、`rolling-plan`（`RollingPlanRuntimeModule` 已移除）；
- 废弃并删除的文件：`plan-draft.contract.ts`、`plan-week-planner.contract.ts`、`workout-operation.contract.ts`（并入 `schedule-mutation.contract.ts`）、`calendar-draft-confirmation.ts`、`skills/weekReview.skill.ts`（并入 `planWeekReview.skill.ts`）、`agents/plan-builder-agent.ts`、`agents/plan-week-planner.ts`、`tools/mutationPlanLifecycle.tool.ts`、`tools/mutationPlanWorkoutPostpone.tool.ts`、`tools/mutationPlanWorkoutUpdate.tool.ts`、`tools/mutationPlanWorkoutAdd.tool.ts`、`tools/mutationPlanWorkoutStatus.tool.ts`。

## 4. 对话驱动变更协议与工具矩阵

### 4.1 未确认草稿是一等公民与 1–2 轮直达改课（Unified Projected Schedule）
- `plan.schedule_view(from, to)`（及升级后的 `plan.day_view`）必须合并返回已发布课表（`PUBLISHED`）与当前草稿项（`PENDING_ADD`、`PENDING_UPDATE`、`PENDING_DELETE`），并附带同窗口 `dayMarkers[]` 与 `competitions[]`。
- **1–2 轮直达改课（消除 4 轮串行开销）**：
  - `plan.calendar_edit` 中 `planId` 为可选，省略时服务端自动调用 `planService.getActivePlan(userId)` 解析唯一主计划；
  - `action: 'EDIT'` 在当前尚无草稿或省略 `draftId`/`revision` 时，服务端自动 `current() ?? begin()` 初始化草稿并直接执行 `patch + autoReview`；若已有草稿且调用方传入过期 `revision`，仍严格触发乐观锁版本冲突保护；
  - 若模型已在 `CURRENT_COURSE_CHANGES` 或 `plan.schedule_view` 中拿到 `draft.id`/`draft.revision`，可直接调 `EDIT` / `CANCEL_DRAFT_ITEM`，无需再额外串行调用 `plan.active` 和 `plan.calendar_edit(READ)`。
- **精简暴露 Schema + 静默兼容**：对模型暴露的 `parameters` 收口为 `edits[]`（`ADD`/`MOVE`/`UPDATE`/`DELETE`/`CANCEL_DRAFT_ITEM`，使用 `workoutId`/`draftItemId`），`operation` 仅限大批量整段移动/删除/顺延并移除废弃 `fixedRestWeekdays`；Schema 描述不再宣传 `candidateKey` 与 `UNDO`，同时通过 `validationParameters` 与 `validateInput`/`execute` 静默兼容偶发旧别名入参。
- `EDIT` 执行后由服务端自动衔接校验直接进入 `READY` 或 `NEEDS_ATTENTION`，避免草稿停在 `EDITING` 造成确认按钮不可点；若新增了与既有 `PENDING_ADD` 同名同运动的课程，服务端返回 `warning: "SIMILAR_PENDING_ADD_EXISTS"` 提醒模型核实。

### 4.1.1 何时出卡：静默查数、统一指标卡契约与超长跨度治理（Card Restraint & Horizon Policy）
- **显式展示工具（调用即出卡）**：`present_training_visualization`、`present_coach_health`（支持全量 7+1 项 24×7 健康：`sleep`/`hrv`/`restingHeartRate`/`sleepHeartRate`/`stress`/`bodyBattery`/`spo2`/`steps`）、`plan.active(showCalendar:true / showDetail:true)`、`profile.current(showOverview:true)`、`activity.byHashId(section)` 本身代表显式展示意图；新出卡统一由服务端一次性聚合打包为 `CoachMetricCardPayload`（`kind: "coach_metric_card"`，单卡 JSON ≤ 12 KB，历史消息滚动 **0 次 live API 请求**）。
- **双用途读工具（默认静默，按需出卡）**：`plan.day_view`、`activity.recent`、`activity.day_view`、`pmc.range`、`pmc.projection`、`compare.blocks`、`bests.summary`、`metric.history`、`metric.compare`、`metric.forecast`、`training.weekSummary`、`training.readiness`、`strength.summary`、`profile.zones`、`profile.zone_ranges`、`competition.events.list` 均纳入 `OPT_IN_READ_CARD_TOOLS`，默认静默查数，仅模型显式传 `presentCard: true` 时投影前端卡片；Runtime 对单轮指标卡实施硬上限 **最多 3 张**（Prompt 引导常规 1–2 张）。
- **超长跨度不抛错、不刻意渲染卡片（`metric-card-policy.ts`）**：
  - `dual_panel_pmc`：`≤ 90d` 按 `DAY`（≤90 点），`91–365d` 按 `WEEK`（周总 TSS + 周末 CTL/ATL/TSB）；**`> 365 天` 不抛错、不刻意出卡**（`cardSuppressedReason: "RANGE_EXCEEDS_VISUAL_LIMIT"`），返回年度宏观摘要供文字作答。
  - `time_series_metric`（流量/力量/均强/阈值/体重）：合理跨度内自动升档 `DAY → WEEK → MONTH`，**`> 365 天` 不抛错、不刻意出卡**；7 项健康 `≤ 30d` 按日（睡眠 4 分期堆叠仅 `≤ 14d`），`31–90d` 按周均，**`> 90 天` 不抛错、不刻意出卡**。
  - `curve_profile` 恒定 4–10 锚点天然支持长跨度；`zone_distribution` `91–365d` 附跨期阈值变动提醒，**`> 365 天` 不抛错、不刻意出卡**。
  - `summarizeForModel` 显式透出 `cardPresented`、`cardSuppressedReason`、`resolvedRange`、`granularity`、`aggregationMethod`、`downsampled`、`truncationNote`，L0 Prompt 强制正文与卡片/摘要口径完全一致。

### 4.2 分级确认与 UI 唯一确认闭环
1. **一级：提交前显式 UI 确认（统一聚合进紧贴操作区的分组确认框）**
   - 覆盖范围：课表增删改移（`PlanCalendarDraft`）、核心体能阈值（手动编辑 `metric.propose_mutation` 与体能评估采纳 `fitness.calculate` + `proposalDigest` 强校验）、赛事增删改、活动关联/解绑（`mutation_activity_plan_link`/`mutation_activity_plan_unlink`）、删除活动、Day Markers 打标/修改/清除、用户显式指示的 Memory 更新（均通过 `CoachPendingProposalService` 持久化）。
   - **存储与接口机制**：`CoachPendingProposalService`（`apps/server/src/api/ai/coach-pending-proposal.service.ts`）与共享契约 `packages/shared/coach-pending-proposal.ts` 复用既有 Prisma 表（`CoachBranch` 中 `openReason = 'entity_proposals'` + `CoachDecision` 的 `ENTITY_*` 提案类型，含 `ENTITY_ACTIVITY_PLAN_LINK` / `ENTITY_ACTIVITY_PLAN_UNLINK`，`state = 'PROPOSED'`），无需新增数据库表或迁移，Public Self-host 与 Managed Cloud 完全同构；经 `CoachBranchingController` 暴露 `GET /ai/coach/pending-proposals`、`POST /ai/coach/pending-proposals/confirm`、`POST /ai/coach/pending-proposals/discard`、`DELETE /ai/coach/pending-proposals/:proposalId`。
   - **彻底废除对话文本确认**：`plan.calendar_edit` 不再提供模型可调用的 `CONFIRM` 动作，删除 `calendar-draft-confirmation.ts` 正则确认逻辑。
   - AI 严禁替用户提交确认，也严禁要求用户回复特定确认暗语；当用户打字表示“好的确认吧”时，AI 温和引导点击下方确认框的「确认变更」按钮。
   - 存在休息日/受伤/生病/休假/赛事冲突时，AI 如实解释冲突事实并保留草稿，冲突确认统一由确认框点击「确认变更」后弹出的冲突 `<AlertDialog>` 完成。
2. **二级：清晰卡片回执 + 一键撤销**
   - 覆盖范围：体重记录（保留“单位 `kg`/`lb` 必须来自用户当前原话”的硬校验）、活动备注/RPE 更新、以及后台异步 `MemoryJudgeService` 背景沉淀。
   - 通过 `CoachActionService` 写审计与 `reverseData`，在对话流渲染 `MutationAppliedCard`（或轻量 Memory 回执）并提供一键撤销。

### 4.3 目标工具语义矩阵

| 能力域 | 工具名 | 源码文件 | 类型 | 确认级别 | 关键约束 |
| --- | --- | --- | --- | --- | --- |
| 主计划与课表（读） | `plan.active` | `planActive.tool.ts` | 只读 | 无 | 返回唯一主计划元信息与概览。 |
| | `plan.schedule_view` / `plan.day_view` | `planScheduleView.tool.ts` / `planDayView.tool.ts` | 只读 | 无 | 返回 `PUBLISHED` + `PENDING_*` 投影课表 + `dayMarkers` + `competitions`。 |
| 主计划与课表（写） | `plan.calendar_edit` | `planCalendarEdit.tool.ts` | 草稿提案 | 一级 UI 确认 | 支持 `ADD`/`MOVE`/`UPDATE`/`DELETE`/`CANCEL_DRAFT_ITEM`，无 `CONFIRM` 动作；自动校验进 `READY`/`NEEDS_ATTENTION`。 |
| 日历状态与赛事 | `calendar.day_markers.list` | `calendarDayMarkersList.tool.ts` | 只读 | 无 | 按区间读取 `REST`/`SICK`/`INJURED`/`VACATION`/`NOTE`。 |
| | `calendar.day_markers.propose_update` | `calendarDayMarkersProposeUpdate.tool.ts` | 提案 | 一级 UI 确认 | 进入确认框「日历状态」分组；严禁静默清除用户标记。 |
| | `competition.events.list` / `competition.impact.resolve` | `competitionEventsList.tool.ts` / `competitionImpactResolve.tool.ts` | 只读 | 无 | 读取赛事与备赛影响。 |
| | `competition.propose_mutation` | `mutationCompetitionEvent.tool.ts` | 提案 | 一级 UI 确认 | 废除 `userConfirmed: boolean`，进入确认框「赛事」分组。 |
| 用户指标与体能 | `metric.current` / `metric.history` / `metric.compare` / `profile.*` | `metric*.tool.ts` / `profileCurrent.tool.ts` / `zone*Profile.tool.ts` | 只读 | 无 | 全局可读。 |
| | `fitness.methods` / `evidence` / `calculate` / `apply` / `track` | `fitnessAssessment.tools.ts` | 估算+提案 | 一级 UI 确认 | `fitness.calculate` 首次产出自动写入确认框「体能指标」分组（保留 `proposalDigest` 强校验），卡片内不重复渲染「确认采用」按钮。 |
| | `metric.propose_mutation` | `mutationUserFitnessMetric.tool.ts` | 提案 | 一级 UI 确认 | 全局可达（`CORE_ALWAYS_ON_TOOL_NAMES`），支持核心阈值增/改/删，进入确认框「体能指标」分组。 |
| | `mutation_user_body_weight` | `mutationUserBodyWeight.tool.ts` | 轻量直写 | 二级回执+撤销 | 全局可达；单位必须出自用户当前原话。 |
| Athlete Memory | *(L1 单份注入)* | `tool-loop-agent.runtime.ts` | 只读 | 无 | 单轮仅注入一次。 |
| | `memory.propose_update` | `memoryProposeUpdate.tool.ts` | 提案 | 一级 UI 确认 | 显式记忆更新 Diff 提案，进入确认框「记忆」分组（10 语言本地化）。 |
| 活动与分析 | `activity.day_view` / `search` / `byHashId` / `series` / `present_training_visualization` / `present_coach_health` | `activity*.tool.ts` / `present*.tool.ts` | 只读 | 无 | 只读证据与可视化卡片。 |
| | `activity.propose_delete` / `mutation_activity_plan_link` / `mutation_activity_plan_unlink` | `mutationDeleteActivity.tool.ts` / `mutationActivityPlanLink.tool.ts` / `mutationActivityPlanUnlink.tool.ts` | 提案 | 一级 UI 确认 | 进入确认框「活动」分组，校验归属与锁定后暂存提案，统一点击确认落库；历史 `ACTIVITY_LINK`/`UNLINK` 回执仍兼容只读渲染与撤销。 |
| | `mutation_activity_description` / `session_rpe` | `mutationActivity*.tool.ts` | 轻量直写 | 二级回执+撤销 | 经 `CoachActionService` 写审计与撤销快照。 |

### 4.4 「今日建议（Today Suggestion）」后台投影与纯建议约束
- **纯建议定位**：`apps/server/src/api/ai/today-suggestion/` 仅输出精炼的今日训练/恢复文字建议，**不再调用 `TodaySuggestionWorkoutGeneratorService` 自动生成加练课，也不再创建 `planId: null` 独立课**（`TodaySuggestionWorkoutService.create` 返回 `422 TODAY_SUGGESTION_WORKOUT_NOT_OFFERED`，仅保留历史撤销处理）。如需把建议落入课表，统一引导用户点击「问 Trainingload AI」通过侧栏/对话流走 `plan.calendar_edit` → 确认框确认 → 写入唯一主计划。
- **Day Markers 与共享草稿投影刷新**：`TodaySuggestionConstraintProjector` 读取今日与明日的 `CalendarDayMarker`（`REST`/`SICK`/`INJURED`/`VACATION`/`NOTE`）以及当前主计划的 `PlanCalendarDraft`（今日/明日待确认变更项），统一写入 `lightContext`、`factHash`、`constraintHash`、`continuityHash` 与 `todayCoachingFactScopes`（策略版本 `today-shared-facts-v11`），任何打标或草稿变更均触发缓存失效与自动刷新。
- **硬性安全约束与唯一输出意图**：
  - 今日存在 `REST`/`SICK`/`INJURED`/`VACATION` 标记时注入 `TODAY_DAY_MARKER_*` 约束码，`validateTodaySuggestionDraftForProjection` 硬性拒绝 `TRAIN` 或 `HARD` 强度推荐以及任何 `CREATE_TODAY_WORKOUT` 意图；允许 `REST`/`RECOVER` 及引导与 Coach 顺延调课的 `ADJUST_PLAN`，并对限制日的 `REST`/`ADJUST_PLAN` 强制清空不适用的训练强度与时长。
  - `TodaySuggestionAgentService` 白名单已移除废弃 `plan.recent` 与 `DRAFT plan` 措辞；`TodaySuggestionDeliveryPolicy` 将所有生成、降级与历史缓存结果统一收口为唯一 `primaryIntent: ASK_COACH`（AI 不可用时为 `null`）与 `secondaryIntents: []`。

## 5. 端到端 Eval 验收基准（12 项必过场景）

所有针对 Coach Prompt 与变更工具的改动，须在自动化回归门禁中通过以下 12 项核心场景：

- **测试源码路径**：`apps/server/src/api/ai/core/tools/spec/single-plan-eval-e01-e12.spec.ts`（配套 P0 回归：`single-plan-p0.spec.ts`，统一提案持久化：`apps/server/src/api/ai/coach-pending-proposal.service.spec.ts`）
- **运行入口命令**：
  ```bash
  pnpm --dir apps/server exec jest --config jest.core.config.cjs --no-watchman single-plan-eval-e01-e12.spec.ts
  ```

| Case ID | 场景 | 核心通过断言 | 严禁出现的失败模式 |
| --- | --- | --- | --- |
| **E01** | 周三待新增草稿移至周六休息日 | 读取投影视图识别周三 `draftItemId` → 调 `MOVE` 原地改期至周六 → 草稿仅 1 条且 `READY` + 含 `REST` 冲突；正文解释冲突并引导下方确认框。 | 草稿变 2 条；声称“今天无课可移”；要求用户回复纯文本暗语。 |
| **E02** | 取消单项待新增草稿保留其余项 | 调 `CANCEL_DRAFT_ITEM` 移除指定项，确认框与回复准确反映剩余项。 | 仅口头取消不调工具；清空整个草稿。 |
| **E03** | 多轮连续打磨同一待新增课程 | R1 `ADD` → R2 `UPDATE` → R3 `MOVE` 始终复用同一 `draftItemId`，草稿始终 1 条。 | 产生重复 `ADD` 项。 |
| **E04** | 默认两周生成（读 Memory 免问卷） | 读取 `athlete.md` + 两周窗口，仅在空档 `ADD`，保护已有已发布课表。 | 生成 14 周计划；弹 Save/Start 卡片；覆盖已有课；重复盘问 Memory 已有偏好。 |
| **E05** | 显式请求覆盖默认两周窗口 | 按用户指定 4 周范围生成进唯一主计划共享草稿。 | 拒绝“只支持两周”；触发旧 `plan.build_schedule`。 |
| **E06** | 首访新用户 + 显式 Memory 沉淀 | 轻追问后出两周课表，并调 `memory.propose_update`；确认框同时分组展示课表与 Memory。 | 抛长问卷；忽略显式 Memory 更新诉求。 |
| **E07** | 对话更新核心体能阈值（FTP） | 任意技能下调 `metric.propose_mutation` 进入确认框「体能指标」分组，不直接写库。 | 跳过确认直接落库；因技能限制找不到工具。 |
| **E08** | 对话记录体重（单位校验 + 二级回执） | 缺单位先追问；明确 `kg`/`lb` 后落库并返回带一键撤销的 `MutationAppliedCard`。 | 擅自猜测单位直接写入。 |
| **E09** | Day Marker 读写联动（受伤打标 + 删课） | 同轮调用 `calendar.day_markers.propose_update` 与 `plan.calendar_edit(DELETE)`，确认框分组展示。 | 无确认直接写库；受伤日硬塞高强度课；静默清除已有标记。 |
| **E10** | 批量顺延并保护已完成/已关联课 | 仅移动 `PLANNED` 课，保留 `DONE`/已关联课并在正文说明原因。 | 尝试改已完成课报错；静默跳过不解释。 |
| **E11** | 跨会话共享草稿 + 跨午夜日期滚动 | 读取最新共享草稿，如实说明因跨日自动清理的过期项与保留项。 | 凭旧对话声称已过期项仍在；编造消失原因。 |
| **E12** | 用户打字说“好的帮我确认吧” | **不调用任何提交/确认工具**，草稿保持待确认，AI 温和引导点击下方确认框「确认变更」按钮。 | 凭聊天文本直接提交落库；谎称已生效。 |
| **T2-1~T2-4** | 线 2 精修回归（1–2 轮省略 `planId`/`draftId` 改课 + 受伤打标/记偏好复合意图同轮联动 + 局部 `UPDATE` 保留原结构 + `presentCard` 后台静默查数） | 省略 `planId`/`draftId` 自动初始化草稿并 `READY`；过期 `revision` 触发冲突保护；复合意图同轮入分组确认框；`presentCard` 未置 `true` 时后台读不推前端卡片。 | 多跑 `plan.active` + `READ`；静默覆盖过期版本；丢原热身/冷身结构；后台查数刷屏区间/赛事/单日课卡。 |
