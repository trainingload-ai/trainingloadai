# Cloud release notes

<!--
Add a section at the top for each new Cloud production release.
Use a level-two heading with the production date (YYYY-MM-DD).
Under each date, use level-three headings for language tags (such as en and zh-Hans).
Write short paragraphs or flat bullet lists about user-visible changes.
-->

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
