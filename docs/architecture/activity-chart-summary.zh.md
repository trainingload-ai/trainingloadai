# 活动图表的日统计与范围汇总

`GET /charts/summary/metric` 默认保持旧版。只有显式传入 `aggVersion=2` 才能通过 `agg` 选择每日统计方式。例如，查询 12 月 1 日至 4 日每天活动的最高平均功率可用

```http
GET /charts/summary/metric?key=power&aggVersion=2&agg=max&start=2026-12-01T00:00:00Z&end=2026-12-04T23:59:59.999Z&sportType=all
```

## 版本与兼容性

- 不传 `aggVersion` 或指定 `aggVersion=1` 时，服务端仍按指标固定求和或求均值，忽略 `agg`。日值始终是数字，缺测补 0。范围的 `avg`、`min`、`max`、`sum` 均为两位小数的字符串。原有 Web 和移动端请求可以继续使用。
- 指定 `aggVersion=2` 时，响应数据增加数字 `aggVersion: 2` 和实际使用的 `agg`。客户端需支持空值、样本数和各指标适用的汇总字段。未知版本、第二版不支持的聚合方式或指标组合返回 HTTP 400。
- 两个版本均按 UTC 自然日给出日点，`mode` 不改变此粒度。`/charts/summary/rows` 和 `/charts/summary/metadata` 不受此次版本选择影响。

## 第二版的统计对象

每条活动贡献一个读数。先按用户、活动可见性、运动类型和开始时间筛选，再按 UTC 日和整个范围分别聚合。日统计与范围汇总在一次数据库查询中读取同一批活动。

| `key` | 每条活动的读数 | 可用 `agg` | 默认 |
| --- | --- | --- | --- |
| `count` | 每条活动计 1 次 | `sum` | `sum` |
| `duration`、`time` | 经过时长 | `avg`、`min`、`max`、`sum` | `sum` |
| `distance`、`elevation` / `climb`、`energy` / `calories` | 分别为距离、爬升、热量 | `avg`、`min`、`max`、`sum` | `sum` |
| `speed`、`power`、`heartRate` / `hr`、`cadence` | 各活动的平均速度、平均功率、平均心率或平均步频 / 踏频 | `avg`、`min`、`max` | `avg` |

- `rows[].time` 是 UTC 日起点。`rows[].value` 采用所选 `agg`，保留至多两位小数。`metadata` 则独立计算全范围所有适用的统计量，数值仍以两位小数字符串返回。仅表中允许求和的指标包含 `sum`。
- 日点和范围的 `samples` 都是有效活动数，类型为数字。0 参与统计，缺测值跳过。没有有效读数时，统计值为 `null`，`samples` 为 0。例外是 `count`，没有活动时日值为 0，范围合计为 `"0.00"`。
- `avg` 对有效活动等权，时长和传感器记录数均不影响权重。范围均值直接按原始读数计算。合并多天时请避免直接平均日均值，需要精确的全范围统计时读取 `metadata`。
- `start` 和 `end` 一起提供，包含两端时刻。只传日期表示当天 UTC 零点。指定范围时补齐所有覆盖的日点。省略两者时返回所有有活动的日期，排除无法归属日期的活动。

## 同一批数据的前后对照

12 月 1 日三条活动的平均功率为 0 W、200 W、缺测，对应峰值为 60 W、450 W、缺测。2 日无活动。3 日一条活动平均 400 W、峰值 600 W。4 日一条活动缺测。

| 请求参数 | 每日 `value` | 范围 `avg` | 范围 `min` | 范围 `max` | 范围 `sum` |
| --- | --- | --- | --- | --- | --- |
| `key=power&agg=max` | `[100,0,400,0]` | `"120.00"` | `"60.00"` | `"600.00"` | `"600.00"` |
| `key=power&aggVersion=2&agg=avg` | `[100,null,400,null]` | `"200.00"` | `"0.00"` | `"400.00"` | 省略 |
| `key=power&aggVersion=2&agg=max` | `[200,null,400,null]` | `"200.00"` | `"0.00"` | `"400.00"` | 省略 |

旧版范围均值按 5 条活动计算，极值比较活动峰值。第二版范围均值按 3 条有效活动计算，极值比较每条活动的平均功率。每日 `samples` 为 `[2,0,1,0]`，范围 `samples` 为 `3`。

对应的可执行示例见 [数据库契约测试](../../apps/server/src/api/charts/spec/activity-summary-timezone.integration.spec.ts)。
