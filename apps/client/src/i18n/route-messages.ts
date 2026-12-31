import { getDeploymentRouteMessagePaths } from "@deployment/managed-messages";

/**
 * Route-level i18n message partitions.
 *
 * Root `[locale]/layout.tsx` ships only the minimal shell/error namespaces.
 * `(main)/layout.tsx` layers on the shared app shell + CoachSidePanel runtime.
 * Heavy route-exclusive namespaces are sunk into dedicated route layouts/pages
 * via `<RouteIntlProvider>` so unvisited routes never serialize unused copy.
 */
function withDeploymentPaths(
  group: string,
  corePaths: readonly string[],
): readonly string[] {
  const extra = getDeploymentRouteMessagePaths(group);
  return extra.length > 0 ? [...corePaths, ...extra] : corePaths;
}

export const ROOT_INTL_PATHS = withDeploymentPaths("root", [
  "AppError",
  "ErrorBoundary",
  "SharedUI",
  "desktopChrome",
  "sidebar",
  "GuestAccess",
  "topBar",
  "SettingsPage",
  "MobileApp",
  "notifications",
  "ActivityTitle",
  "AiCoachPage.fitnessAssessment",
  "AiCoachPage.history",
  "AiCoachPage.actions",
  "AiCoachPage.externalLink",
  "PersonalIntegrations.focusSyncQueued",
  "PersonalIntegrations.focusSyncFailed",
  "AccountInner.deleteAccount.signOutDescription",
  "AccountInner.deleteAccount.cancel",
  "CompetitionEvents.page.title",
  "StrengthLibrary.title",
  "settings.theme",
  "settings.light",
  "settings.dark",
  "settings.system",
  "settings.language",
]);

export const AUTH_INTL_PATHS = withDeploymentPaths("auth", [
  "login",
  "AuthError",
]);

export const ONBOARDING_INTL_PATHS = withDeploymentPaths("onboarding", [
  "OnboardingPage",
  "ThirdPartyConnections",
  "PersonalIntegrations",
  "UserProfile",
  "SelfHostAiSettings",
  "SelfHostAiOnboarding",
  "AiDataConsent",
  "SportCatalog",
  "settings",
  "CalendarHeader",
  "MonthYearPicker",
  "activities",
  "dashboard.overview",
]);

export const OAUTH_POPUP_COMPLETE_INTL_PATHS = withDeploymentPaths(
  "oauthPopupComplete",
  ["OnboardingPage"],
);

export const MAIN_SHELL_INTL_PATHS = withDeploymentPaths("main", [
  // Global AI Coach side panel + chat runtime available from any (main) page
  "AiCoachPage",
  "AiDataConsent",
  "AiOperationErrors",
  "CoachTurnErrors",
  "CalendarMove",
  "CalendarExperience",
  "CalendarDialogs",
  "CalendarSchedule",
  "CalendarWorkoutSession",
  "MobileCalendarTimeline",
  "SportCatalog",
  "StrengthCatalog",
  "StrengthLibrary",
  "WorkoutEditor",
  "WorkoutLoadEstimate",
  "WorkoutPlanChart",
  "ViewWorkoutDialog",
  "PlanCreatePage",
  "PlanMutations",
  "PlanStartConversation",
  "PlanWorkoutActivityLink",
  "RollingPlan",
  "V2PlanDetailPage",
  "V2PlansPage",
  "LogStrengthActivityDialog",
  // Embedded activity preview & metrics reachable from CoachSidePanel / shared cards
  "ActivityDetail",
  "ActivityTimeline.retry",
  "ActivityWeather",
  "ActivityLaps",
  "ActivityMap",
  "ActivityPowerPage",
  "HeartRatePage",
  "HeartRatePowerRatio",
  "PacePage",
  "Overview",
  "RunningDynamicsPage",
  "SwimOverview",
  "UserProfile.fields.heartRateZoneModel.help",
  "CadenceChart",
  "ElevationChart",
  "EpocChart",
  "HeartRateChart",
  "PaceChart",
  "PowerChart",
  "StanceTimeChart",
  "StrideChart",
  "TemperatureChart",
  "activities",
  "activityDetails",
  "dashboard",
  "HealthOverview",
  "PMC",
  "PmcProjection",
  "VdotForecast",
  "V2ActivitiesPage",
  // Mobile home header slot controls render inside (main)/layout's MobileNavigationHeader
  // outside (main)/page's HOME_INTL_PATHS provider.
  "V2HomePage.workbenchConfigurator",
  // Shared metric cards (CoachSidePanel + /ai-coach + Overview) reuse PowerProfile & Zone polarization copy.
  "V2HomePage.deepAnalytics",
  "PowerProfile.levels",
  "ColorPicker",
  "sportType",
]);

export const HOME_INTL_PATHS = withDeploymentPaths("home", [
  "MobileAnalytics.tabs.navigationLabel",
  "V2HomePage",
  "HomeOnboardingHandoff",
  "V2ActivitiesStatsPage",
  "PowerProfile.levels",
]);

export const ACCOUNT_INTL_PATHS = withDeploymentPaths("account", [
  "ThirdPartyConnections",
  "PersonalIntegrations",
  "UserProfile",
  "AccountPage",
  "AccountInner",
  "ZoneSettings",
  "UsagePage",
  "SelfHostAiSettings",
  "AthleteMemory",
  "CalendarHeader",
  "V2HomePage",
]);

export const ME_INTL_PATHS = withDeploymentPaths("me", [
  "V2MePage",
  "ThirdPartyConnections",
  "PersonalIntegrations",
  "UserProfile",
  "AccountPage",
  "AccountInner",
  "ZoneSettings",
  "UsagePage",
  "SelfHostAiSettings",
  "settings",
  "bestDistance",
  "dateSelector",
  "activityFilter",
  "V2HomePage",
  "ActivityTimeline.moveUp",
  "ActivityTimeline.moveDown",
  "CalendarSettings.view",
]);

export const SETTINGS_INTL_PATHS = withDeploymentPaths("settings", [
  "settings",
  "UsagePage",
  "SelfHostAiSettings",
  "McpHub",
]);

export const USAGE_INTL_PATHS = withDeploymentPaths("usage", [
  "UsagePage",
  "SelfHostAiSettings",
  "V2HomePage",
]);

export const AI_COACH_INTL_PATHS = withDeploymentPaths("aiCoach", [
  "V2HomePage",
  "V2PlanCreatePage",
  "ActivityTimeline",
  "CompetitionEvents",
  "AIAnalysis",
  "PlanSummary",
  "PlanActivationDialog",
  "WeekSummaryCell",
  "MonthYearPicker",
  "CalendarHeader",
]);

export const CALENDAR_INTL_PATHS = withDeploymentPaths("calendar", [
  "Calendar",
  "DayCell",
  "CompetitionEvents",
  "PlanSummary",
  "WeekSummaryCell",
  "MonthYearPicker",
  "CalendarHeader",
  "CalendarSettings",
  "CalendarViews",
  "RichTextToolbar",
  "V2PlanPage",
  "ActivityTimeline",
]);

export const DAY_INTL_PATHS = withDeploymentPaths("day", [
  "V2DayPage",
  "CompetitionEvents",
  "ActivityTimeline",
]);

export const COMPETITIONS_INTL_PATHS = withDeploymentPaths("competitions", [
  "CompetitionEvents",
]);

export const ACTIVITIES_LIST_INTL_PATHS = withDeploymentPaths(
  "activitiesList",
  ["V2ActivitiesStatsPage.heatmap", "ActivitySharePoster"],
);

export const ACTIVITY_DETAIL_INTL_PATHS = withDeploymentPaths(
  "activityDetail",
  [
    "ActivityTimeline",
    "ActivityNotFound",
    "AIAnalysis",
    "ActivityPlanLink",
    "ActivitySharePoster",
  ],
);

export const ACTIVITIES_SEARCH_INTL_PATHS = withDeploymentPaths(
  "activitiesSearch",
  ["V2ActivitiesSearchPage"],
);

export const ACTIVITIES_STATS_INTL_PATHS = withDeploymentPaths(
  "activitiesStats",
  ["V2ActivitiesStatsPage", "dateSelector", "CalendarHeader", "TimeFilters"],
);

export const PLANS_INTL_PATHS = withDeploymentPaths("plans", [
  "V2PlanPage",
  "V2PlanCreatePage",
  "PlanTemplateDetail",
  "PlanTemplateCoachReminder",
  "PlanActivationDialog",
  "PlanSummary",
  "PlanEditor",
  "RichTextToolbar",
  "AIAnalysis",
]);

export const DASHBOARD_INTL_PATHS = withDeploymentPaths("dashboard", [
  "UserProfile",
  "dateSelector",
  "CalendarHeader",
]);

export const METRICS_INTL_PATHS = withDeploymentPaths("metrics", [
  "power",
  "bestDistance",
  "dateSelector",
  "activityFilter",
  "GlobalHeartRatePage",
  "UserProfile",
]);

export const POWER_INTL_PATHS = withDeploymentPaths("power", [
  "power",
  "dateSelector",
]);

export const PACE_INTL_PATHS = withDeploymentPaths("pace", [
  "bestDistance",
  "dateSelector",
  "activityFilter",
]);

export const HEART_RATE_INTL_PATHS = withDeploymentPaths("heartRate", [
  "GlobalHeartRatePage",
  "UserProfile",
  "dateSelector",
]);

export const PMC_INTL_PATHS = withDeploymentPaths("pmc", ["dateSelector"]);

export const MAP_INTL_PATHS = withDeploymentPaths("map", [
  "MapPage",
  "ActivitySharePoster",
  "dateSelector",
  "activityFilter",
]);
