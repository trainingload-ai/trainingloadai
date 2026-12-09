export type MobileTabId = "today" | "coach" | "calendar" | "me";

const ME_ROUTES = new Set([
  "me",
  "activities",
  "exercise-library",
  "map",
  "dashboard",
  "pmc",
  "power",
  "heart-rate",
  "pace",
  "notifications",
  "usage",
  "analysis",
  "account",
  "settings",
  "competitions",
]);

export function getRouteRoot(pathname: string) {
  return pathname.split("?")[0]?.split("/").filter(Boolean)[0] ?? "";
}

export function getActiveMobileTab(pathname: string): MobileTabId | null {
  const route = getRouteRoot(pathname);
  if (!route) return "today";
  if (route === "metrics" || route === "plan") return "today";
  if (route === "plans") return "calendar";
  if (route === "ai-coach" || route === "coach") return "coach";
  if (route === "calendar") return "calendar";
  return ME_ROUTES.has(route) ? "me" : null;
}

export function isMobileTabRoot(pathname: string) {
  const normalized = `/${pathname.split("?")[0]?.split("/").filter(Boolean).join("/") ?? ""}`;
  return ["/", "/ai-coach", "/calendar", "/me"].includes(normalized);
}
