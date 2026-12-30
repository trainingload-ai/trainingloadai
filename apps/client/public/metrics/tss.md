# 训练负荷（Training Load）与功率 TSS

Trainingload.ai 采用两层训练负荷体系：

## 1. 统一顶层度量：Training Load（100 = 1 小时阈值强度）

用于驱动 PMC（CTL / ATL / TSB）、日历周累计以及计划预估 vs 实际负荷对比。所有轨道最终统一映射到「100 = 1 小时阈值强度」的标尺上。

## 2. 四条计算轨道与默认优先级

默认优先级为 **`HEART_RATE` > `POWER` > `PACE` > `SESSIONRPE`**（可在设置中调整顺序）：

- **内部负荷 · `HEART_RATE`（`TRIMP100`）**：基于归一化 Banister 指数 TRIMP（缺 LTHR 时运行时回退 `0.88 × MAX_HR`）。注：心率详情页显示的是原始 Banister TRIMP，进入统一 Load / PMC 的是归一化 `TRIMP100`。
- **外部负荷 · `POWER`（Coggan `Power TSS`）**：`100 × (秒数 / 3600) × (NP / FTP)²`，仅在存在实测功率计数据时计算。
- **外部负荷 · `PACE`**：跑步有体重时采用 Skiba **`GOVSS`**（结合速度与坡度），无体重时采用 `RUNNING_PACE_ESTIMATE`（基于 `TP/CS`）；游泳采用 Skiba **`SwimScore`**；骑行采用 Skiba **`BikeScore`**。
- **主观内部负荷 · `SESSIONRPE`**：`时长(分) × RPE ÷ 6`（100 = 1 小时 RPE 10）。

> Normalized Power (NP), Intensity Factor (IF), and Training Stress Score (TSS) are registered trademarks of Peaksware, LLC.
