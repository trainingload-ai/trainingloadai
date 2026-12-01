# 产品 AI Coach skills

产品技能位于 `apps/server/src/api/ai/core/skills/`，与 Codex 工程技能独立。`skill.registry.ts` 注册全部任务，`description` 定义交付物，`whenToUse` 区分会改变入口选择的分支；正文提供独有判断、证据选择、必要问题和完成条件。名称与别名保持历史兼容。

常驻 prompt 维护角色、证据、时间、沟通和确认原则。技能正文维护任务判断；`prompt-contracts/` 按领域注入共享语义；工具 schema 维护载荷，服务维护 ownership、revision、确认和不可变范围。简单定义可以直接回答，简单查询可以直接调用工具，无需先激活技能或完成固定问卷。

## 发现与能力边界

普通聊天在无技能和已有 active skill 时都能看到目录；激活后使用精简任务描述，切换通过现有 `skill.activate` 更新下一步提示词与工具 scope。交接保留打开的具体计划、日期范围、已确认限制和必要证据。`plan.active` 可能不是用户打开的计划。

路由规则与目录写在同一处（`coach.prompt.ts` 的 `# Available skills`），并按是否已有 active skill 给出两种表述：

- 无 active skill：说明同一时刻只有一个技能、激活即替换、指引与工具在下一步生效；按用户想要的结果分流（稳定概念直接回答，单次查询或单张卡片直接调用工具，目录条目命名的判断/复盘/提案/计划类任务先激活再在同一轮继续）。
- 已有 active skill：目标未变时留在当前技能（追问、回答提问、顺带的定义都不需要切换）；目标变为其他技能的结果、当前技能指明交接、或任务所需工具未在当前范围内时才切换。列表只列其他技能，当前技能由 `# Active skill` 段承载。

`skill.activate` 成功时返回规范名称、描述和 `next` 下一步指令，不再回传整份目录；重复激活当前技能返回“未变化”；失败时返回 `availableSkills` 供模型改选。技能是内部工作上下文，名称和切换过程不出现在给用户的回复中。

创建可保存的新计划先进入 `plan-builder`，随后在该技能内完成适配评估和草案交付。`plan-cycle-review` 可做适配评估，需要生成新计划时交接给 `plan-builder`。两种计划工具在提供给模型和执行时都检查当前技能。服务发起的既有问题复核继续使用该问题的专用工具范围。

`athlete-state`、`activity-review`、`period-review`、`plan-review-adjustment`、`rolling-plan` 和 `workout-generator` 由服务编排，不作为普通聊天的激活入口。服务按名称和旧别名查找仍可用。隐藏目录只是发现面设计，不承担授权：后台任务先按固定 candidate/allowed 工具集筛选，再排除写入和草案工具；换技能不能扩大这个集合。后台 prompt 不提供聊天切换目录，也不注入交互式 Workout operation 合同。

持久化问题回复恢复其实际 owner；专属 fitness 操作保留原采用/追踪协议。仅存在一个未完成测评，不会把以“今天”“根据”或“apply”开头的新目标自动归入测评。具体旧协议短回复仍能继续原任务，宽泛自然语言由模型结合当前目标判断。

## 相邻任务与组合

| 当前目标 | 入口与结束条件 | 后续边界 |
| --- | --- | --- |
| 概念、个人数值含义、新估计 | `metric-explainer` 解释；`fitness-assessment` 提交新结果、具体 blocker 或必要问题 | 图形/量化关系交 `training-analytics`；估计采用和跟踪分别确认 |
| 性能是否改善 | `performance-review` 给可比结果、进步判断与限制 | 数值趋势交 analytics；重新估计能力交 fitness |
| 近期是否训练 | `readiness-check` 给继续/减量/替换/休息；后台按 caller 合同提交 | 首页服务随后调用 generator 构造单 Workout，后者不重新决定训练适宜性 |
| 训练周回顾 | 聊天 `week-review` 给周判断与下一优先项；后台 `period-review` 交对应 scale digest | 计划执行对下一周的影响交 `plan-week-review` |
| 具体保存计划 | `plan-followup` 保持打开对象，狭窄问题可直接完成 | 日/周/全周期问题交对应 review；不会因为另有 ACTIVE 计划而换对象 |
| 新计划与可行性 | `plan-builder` 在 suitability READY 后交可保存草案；`plan-cycle-review` 评价可见未保存或已保存计划 | 评审本身不创建新计划；真正新周期 brief 交 builder |
| 保存 DRAFT 启动 | `plan-start` 评估同一计划，START preview→PLAN_START 卡→后来确认→提交回执 | 启动后可用性或剩余课程日期改变交 `plan-followup`，由日历工作草稿（`plan.calendar_edit`）处理，保留原起点和历史 |
| 剩余安排或处方变化 | 聊天里的改期、删除、顺延、跳过和固定休息日变化走日历工作草稿 `plan.calendar_edit`；处方变化用 ADAPT；完整继任计划才用 SUPERSEDE。SCHEDULE 预览只用于两处：日历拖动会话（服务端强制）和修订运动员点名的待确认日历调整 | 分页完整范围、明确 preserve 和当前确认；预览不是已写入 |
| 具体课程编辑与设备问题 | `workout-management` 给完整可评审变更；`integration-support` 给当前可用状态与支持的下一步 | 本地提交、第三方同步和设备送达分别陈述 |
| 后台复盘与构造 | 单 Activity snapshot→review；计划 day/week/cycle judgment→adjustment compiler；settled purpose→generator | 所有后台终点由 caller 的 schema 和 submit 校验，不能进入聊天确认流程 |
| 持续计划后台候选 | `rolling-plan` 按 MONTH 提交剩余自然月策略，按 WEEK/ADJUST 提交同一 ISO 自然周的未来 SCHEDULE 候选 | 跨月周复用两个自然月策略；个人设置缺口提交 NEEDS_INPUT；候选交计划域验证和发布，不创建 Decision |

`RollingPlanCandidateService.propose` 通过真实 `AiService.runBackgroundCoachTask` 和 `ReviewModelCallGuard` 协调候选；固定使用 USER 费用、同意与资格检查，不允许用户问题或绕过同意。调用者显式提供完整计划、窗口、相关日历、date-effective 限制和外部训练/健康事实，不能把默认背景上下文当作完整证据。只读工具上限为 `training.data_coverage`、`plan.by_id`、`workout.intensity_strategy`，前两者必须完成才能提交。月/周内容缺证据时保守处理；需要个人设置才能安全继续时，后台结果以 NEEDS_INPUT 结束，由端口返回稳定错误及原因，不打开确认流程或以高强度兜底。

候选结果固定当前任务的 planId、月份或 range.from/to；schedule 不接受 `scheduleConstraints`、`qualityContractTransition`、`rolling` 等设置变更。结构、目标与范围由候选端口验证，课程执行结构、历史保护、当前策略、租约和最终写入仍由计划域验证。自动行为必须由服务的有效策略和工具授权执行，技能文字不能授予新权限。

技能事件显示使用共享 `COACH_SKILL_LABELS` 的 `rolling-plan` → `rollingPlan` 映射，以及全部 10 个 `client-core` locale 的 `AiCoachPage.timeline.skills.rollingPlan`。Web 与 Native 消费同一稳定身份和本地化 key；Native 组合方需同步这些公共目录，不把内部 skill ID 当作可见文案。后台结果通知标题复用用户偏好语言与全部 10 个 server locale 的 `common.notification.rollingPlan.*`，不在运行时拼接固定语言标题。

## 验证与解释限制

确定性回归覆盖真实注册表的建议工具可达性、目录/别名、逐步技能切换、问题 owner 续接、后台能力上限及提示词预算。generic 保持 15k 字符、builder 保持 20k；其余 active prompt 也检查大小，并按真实后台模式注入合同。共享 payload 只在需要的任务加载。

共享合同以带标题的独立段落注入：日历改期/删除/跳过规则（`plan-calendar-edit.contract.ts`）排在技能正文之后、`# Workout operation decision guide` 之前。今日建议后台任务的字数上限与稀疏历史阈值由 `today-suggestion-draft.validator.ts` 导出，指令文本引用同一组常量，避免提示词与校验器漂移。

`plan-builder` 的逐周生成（`plan-week-planner`，内部技能）遵循三条约定：周任务输入带服务端算好的 `weekCalendar`（每个 `dayIndex` 对应的日期、星期、是否可用、当日时长上限），`dayIndex` 是计划周内的第几天而非 ISO 星期；被拒后重新提交的课程直接替换已存课程，`repairSessionIds` 只是可选说明，已存且未重交的课程及其意图保持不变；课程里多出的意图字段在服务端丢弃，不作为整周拒绝理由。真实约束（可用日期、每周训练天数上限、每日时长上限、DSL 合法性、REQUIRED 周总量）仍是硬校验；训练天数上限在提交分配时就检查，反馈列出每天的课程并给出一个不超当日上限的具体挪法，同一天可排两节课。每日时长上限只约束能算出时长的日常训练：按距离处方、算不出确切时长的课程只给 `UNKNOWN_DURATION` 提醒，不再拒绝；`RACE` 周承载目标赛事，赛事不为日常预算截短，该周各日不设每日时长硬上限。这两条在草稿校验、计划保存与启动、日历写入中一致生效。只有 brief 把赛事固定在不可用日时，规划器才把它留在课程之外并在说明里写明比赛日。generation-first 下，写明目标距离的测试课在任何阶段都接受，周任务与最终交付使用同一规则。`blueprint.durationPolicy` 可作为未单独设置的周的默认值。 周任务的输入校验失败次数只受其步数预算约束，不套用界面卡片工具的三次上限，因为周任务没有可降级的卡片，连续几次各不相同、逐步收敛的修正不应被截断。工具调用的 JSON 若只是在完整的值之后缺少结尾括号，运行时会补齐后再校验，内容不做任何改动；其他损坏仍退回模型。固定训练日的日历约束在 `plan.build_schedule` 绑定前就检查是否覆盖到计划最后一天（最后一周可能晚于比赛日），避免绑定后每周都因无法修正的窗口失败。 generation-first 生成时，日上限硬缓冲之外再多放 1 分钟只记提醒不拒绝，消化常见热身取整越界；日历写入仍用原硬上限；`maxMinutesByIsoWeekday` 里的 0 是当天 0 分钟上限，解析时保留，避免草稿侧回退到每日总上限后与评估不一致。评估时写在 blueprint 外的 `executionNotes` / `exactWeeklyMinutesEvidenceIndex` 与写在内同义；`INCLUDE` 力量时若漏了 STRENGTH 会自动补上；NEEDS_ADJUSTMENT 未标 `recommended` 时默认推荐第一条。

这些验证证明配置和运行时边界，不量化模型回答质量。人工情景复核仍需覆盖：VO2max 当前/新估计/四周预测/干预效果，缺失记录与真正休息，未链接执行，长计划分页，DRAFT 与其他 ACTIVE 并存，以及 START 后的 SCHEDULE。任何未来模型评估都应使用独立工具事实和结果边界作依据，不能把 prompt 同义字符串断言当作质量证据。
