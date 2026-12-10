/** Matches `MOBILE_MEDIA_QUERY` (`(max-width: 767px)`) in `@/hooks/use-mobile`. */
export const COACH_MOBILE_MEDIA_QUERY = "(max-width: 767px)";

/**
 * Returns whether the current viewport uses the mobile bottom-bar layout (< 768px).
 * On mobile viewports, "Ask Trainingload AI" routes into `/ai-coach` instead of
 * opening the fullscreen Coach side-panel overlay.
 */
export function isMobileCoachViewport(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia(COACH_MOBILE_MEDIA_QUERY).matches;
}
