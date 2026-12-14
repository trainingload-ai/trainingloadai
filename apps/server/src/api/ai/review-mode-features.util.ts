/** Compatibility fields for clients that still read the old settings endpoint.
 * Manual analysis uses ai.activityReview and explicit consent independently. */
export function parseAiReviewModeFeatures(rawValue: unknown) {
  const raw = String(rawValue ?? '').trim();
  let planReview = !['0', 'false', 'no'].includes(raw.toLowerCase());
  if (raw.startsWith('{')) {
    try {
      planReview = JSON.parse(raw).planReview !== false;
    } catch {
      // Preserve the historical plan preference default for malformed settings.
    }
  }
  return {
    activityReview: false,
    dailyReview: false,
    weeklyReview: false,
    monthlyReview: false,
    planReview,
  };
}
