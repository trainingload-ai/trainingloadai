export function buildRetiredPlanCreatePrompt(
  locale: string,
  params?: { sport?: string | null; distance?: string | null; goal?: string | null },
): string {
  const zh = locale.startsWith("zh");
  const details = [params?.sport, params?.distance, params?.goal]
    .map((v) => v?.trim())
    .filter((v): v is string => Boolean(v));
  if (zh) {
    return details.length > 0
      ? `请帮我结合 ${details.join(" / ")} 目标，为我的主计划安排今天之后本周和下周的训练课程。`
      : "请帮我为我的主计划安排今天之后本周和下周的训练课程。";
  }
  return details.length > 0
    ? `Please help me plan workouts (${details.join(" / ")}) for the rest of this week and next week in my primary training plan.`
    : "Please help me plan workouts for the rest of this week and next week in my primary training plan.";
}
