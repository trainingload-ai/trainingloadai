import {
  Activity01Icon,
  Calendar03Icon,
  Home09Icon,
} from "@hugeicons/core-free-icons";

export const TRAINING_LINKS = [
  { key: "home", href: "/", icon: Home09Icon },
  { key: "calendar", href: "/calendar", icon: Calendar03Icon },
  { key: "activities", href: "/activities", icon: Activity01Icon },
] as const;

export type TrainingSectionKey = (typeof TRAINING_LINKS)[number]["key"];

export interface WorkspaceBreadcrumbItem {
  parentKey: TrainingSectionKey;
  parentHref: "/" | "/calendar" | "/activities";
  current:
    | { namespace: "sidebar"; key: string }
    | { namespace: "desktopChrome"; key: string };
}

const HOME_ROUTES = new Set([
  "",
  "health",
  "notifications",
  "dashboard",
  "metrics",
  "pmc",
  "power",
  "heart-rate",
  "pace",
]);

const CALENDAR_ROUTES = new Set([
  "calendar",
  "plans",
  "plan",
  "competitions",
  "exercise-library",
  "day",
]);

const ACTIVITIES_ROUTES = new Set(["activities", "map", "routes"]);

function splitPathSegments(routeOrPathname: string): string[] {
  const trimmed = routeOrPathname.split(/[?#]/)[0] ?? "";
  if (!trimmed || trimmed === "/") return [];
  if (!trimmed.startsWith("/")) return [trimmed];
  return trimmed.split("/").filter(Boolean);
}

export function getTrainingSection(
  routeOrPathname: string,
): TrainingSectionKey | undefined {
  const segment = splitPathSegments(routeOrPathname)[0] ?? "";
  if (HOME_ROUTES.has(segment)) return "home";
  if (CALENDAR_ROUTES.has(segment)) return "calendar";
  if (ACTIVITIES_ROUTES.has(segment)) return "activities";
  return undefined;
}

/**
 * Resolves the desktop top-bar breadcrumb for standalone secondary routes.
 * Primary root pages ("/", "/calendar", "/activities", "/ai-coach", "/settings")
 * return null so their own toolbar controls keep full width.
 */
export function getWorkspaceBreadcrumb(
  pathname: string | null | undefined,
): WorkspaceBreadcrumbItem | null {
  if (!pathname) return null;
  const segments = splitPathSegments(pathname);
  const [first, second, third] = segments;
  if (!first) return null;

  if (first === "competitions") {
    return {
      parentKey: "calendar",
      parentHref: "/calendar",
      current: { namespace: "sidebar", key: "competitions" },
    };
  }

  if (first === "health") {
    return {
      parentKey: "home",
      parentHref: "/",
      current: { namespace: "desktopChrome", key: "breadcrumbs.health" },
    };
  }

  if (first === "notifications") {
    return {
      parentKey: "home",
      parentHref: "/",
      current: { namespace: "desktopChrome", key: "breadcrumbs.notifications" },
    };
  }

  if (first === "activities" && second) {
    if (second === "stats") {
      return {
        parentKey: "activities",
        parentHref: "/activities",
        current: { namespace: "desktopChrome", key: "breadcrumbs.stats" },
      };
    }
    if (second === "search") {
      return {
        parentKey: "activities",
        parentHref: "/activities",
        current: { namespace: "desktopChrome", key: "breadcrumbs.search" },
      };
    }
    return {
      parentKey: "activities",
      parentHref: "/activities",
      current: {
        namespace: "desktopChrome",
        key: "breadcrumbs.activityDetail",
      },
    };
  }

  if (first === "map" || first === "routes") {
    return {
      parentKey: "activities",
      parentHref: "/activities",
      current: { namespace: "sidebar", key: "map" },
    };
  }

  if (first === "dashboard" && second === "fitness-metric") {
    return {
      parentKey: "home",
      parentHref: "/",
      current: { namespace: "desktopChrome", key: "breadcrumbs.fitnessMetric" },
    };
  }

  if (first === "metrics" && second) {
    if (second === "pmc") {
      return {
        parentKey: "home",
        parentHref: "/",
        current: { namespace: "sidebar", key: "pmc" },
      };
    }
    if (second === "power") {
      return {
        parentKey: "home",
        parentHref: "/",
        current: { namespace: "sidebar", key: "power" },
      };
    }
    if (second === "hr") {
      return {
        parentKey: "home",
        parentHref: "/",
        current: { namespace: "sidebar", key: "heartRate" },
      };
    }
    if (second === "pace" && third === "best-distance") {
      return {
        parentKey: "home",
        parentHref: "/",
        current: { namespace: "sidebar", key: "bestDistance" },
      };
    }
    if (second === "pace") {
      return {
        parentKey: "home",
        parentHref: "/",
        current: { namespace: "sidebar", key: "pace" },
      };
    }
  }

  if (first === "pmc") {
    return {
      parentKey: "home",
      parentHref: "/",
      current: { namespace: "sidebar", key: "pmc" },
    };
  }
  if (first === "power") {
    return {
      parentKey: "home",
      parentHref: "/",
      current: { namespace: "sidebar", key: "power" },
    };
  }
  if (first === "heart-rate") {
    return {
      parentKey: "home",
      parentHref: "/",
      current: { namespace: "sidebar", key: "heartRate" },
    };
  }
  if (first === "pace") {
    return {
      parentKey: "home",
      parentHref: "/",
      current: {
        namespace: "sidebar",
        key: second === "best-distance" ? "bestDistance" : "pace",
      },
    };
  }

  if (first === "plans") {
    if (second === "templates") {
      return {
        parentKey: "calendar",
        parentHref: "/calendar",
        current: { namespace: "desktopChrome", key: "breadcrumbs.templates" },
      };
    }
    if (second === "create") {
      return {
        parentKey: "calendar",
        parentHref: "/calendar",
        current: { namespace: "desktopChrome", key: "breadcrumbs.createPlan" },
      };
    }
    return {
      parentKey: "calendar",
      parentHref: "/calendar",
      current: { namespace: "desktopChrome", key: "breadcrumbs.planDetail" },
    };
  }

  if (first === "day" && second) {
    return {
      parentKey: "calendar",
      parentHref: "/calendar",
      current: { namespace: "desktopChrome", key: "breadcrumbs.day" },
    };
  }

  if (first === "exercise-library") {
    return {
      parentKey: "calendar",
      parentHref: "/calendar",
      current: {
        namespace: "desktopChrome",
        key: "breadcrumbs.exerciseLibrary",
      },
    };
  }

  return null;
}
