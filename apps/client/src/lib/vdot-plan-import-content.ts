const en = {
  eyebrow: "VDOT plan import",
  title: "Review workouts to add to your plan",
  subtitle:
    "Confirm the schedule below to append these workouts directly to your current training plan. Existing sessions are preserved.",
  loading: "Loading your plan…",
  errorTitle: "This import link is unavailable",
  errorText: "It may have expired, already been used, or become invalid.",
  retry: "Try again",
  back: "Back to calendar",
  summary: "Import summary",
  badge: "APPEND TO PRIMARY PLAN",
  vdot: "Current VDOT",
  weeks: "Weeks",
  workouts: "Workouts",
  starts: "Starts",
  generated: "Generated",
  paces: "Training paces",
  schedule: "Weekly schedule",
  week: "Week",
  confirm: "Add to my training plan",
  confirming: "Adding to training plan…",
  cancel: "Cancel",
  warning: "Plan notes",
  disclosure:
    "Training intensities reference VDOT and E/M/T/I/R concepts. This is a Trainingload.ai-generated plan, not an official Jack Daniels or VDOT O2 plan.",
  draftNote:
    "Confirming appends all workouts directly to your active primary training plan. Existing sessions on overlapping dates are kept alongside the new workouts.",
  importError: "Could not add workouts to your training plan. Please try again.",
  importedToast: (count: number) => `Added ${count} workouts to your training plan.`,
  importedOverlapToast: (count: number, overlapCount: number) =>
    `Added ${count} workouts to your training plan (${overlapCount} date${overlapCount === 1 ? "" : "s"} also had existing sessions).`,
  zones: {
    E: "Easy",
    M: "Marathon",
    T: "Threshold",
    I: "Interval",
    R: "Repetition",
  },
  weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

const zh = {
  eyebrow: "VDOT 计划导入",
  title: "确认追加到当前训练计划",
  subtitle:
    "确认下方结构后，系统会将这些训练课程直接追加到你的当前主计划，原有课程不会被覆盖。",
  loading: "正在读取训练计划…",
  errorTitle: "这个导入链接已不可用",
  errorText: "链接可能已经过期、使用过或内容无效。",
  retry: "重试",
  back: "返回日历",
  summary: "导入摘要",
  badge: "直接追加到主计划",
  vdot: "当前 VDOT",
  weeks: "周数",
  workouts: "课程数量",
  starts: "开始日期",
  generated: "生成时间",
  paces: "训练配速",
  schedule: "逐周安排",
  week: "第",
  confirm: "追加到当前训练计划",
  confirming: "正在追加到训练计划…",
  cancel: "取消",
  warning: "计划提示",
  disclosure:
    "训练强度参考 VDOT 与 E/M/T/I/R 理念。这是 Trainingload.ai 自有规则生成的计划，不是 Jack Daniels 或 VDOT O2 官方计划。",
  draftNote:
    "确认后会将全部课程直接加入你的当前主计划；若同日已有课程，原有安排会保留并与新课程并存。",
  importError: "暂时无法追加到训练计划，请重试。",
  importedToast: (count: number) => `已将 ${count} 节课程追加到你的训练计划。`,
  importedOverlapToast: (count: number, overlapCount: number) =>
    `已将 ${count} 节课程追加到你的训练计划（其中 ${overlapCount} 天原有课程已保留）。`,
  zones: {
    E: "轻松跑",
    M: "马拉松配速",
    T: "乳酸阈值",
    I: "间歇跑",
    R: "重复跑",
  },
  weekdays: ["周一", "周二", "周三", "周四", "周五", "周六", "周日"],
};

export function getVdotPlanImportCopy(locale: string) {
  if (locale === "zh-hant") {
    return {
      ...zh,
      title: "確認追加到目前訓練計畫",
      subtitle:
        "確認下方結構後，系統會將這些訓練課程直接追加到你目前的主計畫，原有課程不會被覆蓋。",
      back: "返回行事曆",
      summary: "匯入摘要",
      badge: "直接追加到主計畫",
      workouts: "課程數量",
      confirm: "追加到目前訓練計畫",
      confirming: "正在追加到訓練計畫…",
      cancel: "取消",
      draftNote:
        "確認後會將全部課程直接加入你目前的主計畫；若同日已有課程，原有安排會保留並與新課程並存。",
      importError: "暫時無法追加到訓練計畫，請重試。",
      importedToast: (count: number) => `已將 ${count} 節課程追加到你的訓練計畫。`,
      importedOverlapToast: (count: number, overlapCount: number) =>
        `已將 ${count} 節課程追加到你的訓練計畫（其中 ${overlapCount} 天原有課程已保留）。`,
      disclosure:
        "訓練強度參考 VDOT 與 E/M/T/I/R 理念。這是 Trainingload.ai 自有規則產生的計畫，不是 Jack Daniels 或 VDOT O2 官方計畫。",
    };
  }
  return locale.startsWith("zh") ? zh : en;
}
