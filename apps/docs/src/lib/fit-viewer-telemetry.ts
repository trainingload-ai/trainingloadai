import { trackMarketingEvent } from "@/lib/analytics";
import {
  TOOL_ANALYTICS_SCHEMA_VERSION,
  trackToolEvent,
  type ToolErrorCode,
  type ToolEventName,
} from "@/lib/tool-analytics";

export const FIT_VIEWER_TOOL_ID = "fit_file_viewer" as const;

export type FitEntrySource = "inspect_file" | "try_sample_fit" | "handoff_fit";
export type FitInputMethod = "picker" | "drop" | "sample" | "handoff";
export type FitViewerTab = "overview" | "3d_route" | "charts" | "fit_messages";
export type FitViewerVizType =
  | "route_3d"
  | "elevation_profile"
  | "multi_metric_chart"
  | "route_poster";
export type FitViewerCtaSource =
  | "first_download_dialog"
  | "footer_promo"
  | "parse_failure_alert"
  | "workbench_integrity_banner";
export type FitViewerErrorCategory =
  | "validation"
  | "handoff"
  | "invalid_fit"
  | "no_messages"
  | "file_read"
  | "worker"
  | "sample_load"
  | "decode"
  | "export"
  | "poster_export";
export type FitPromptDismissReason =
  | "close_button"
  | "escape"
  | "outside_click"
  | "cta_click";

export type FitFirstDownloadPromptEvent =
  | "fit_viewer_first_download_prompt_shown"
  | "fit_viewer_first_download_prompt_dismissed";

const SUPPORTED_LOCALES = [
  "en",
  "de",
  "fr",
  "es",
  "pt-BR",
  "it",
  "ko",
  "ja",
  "zh",
  "zh-hant",
] as const;

const STANDARD_MESSAGE_GROUPS = [
  "fileIdMesgs",
  "fileCreatorMesgs",
  "activityMesgs",
  "sessionMesgs",
  "lapMesgs",
  "splitSummaryMesgs",
  "splitMesgs",
  "lengthMesgs",
  "recordMesgs",
  "eventMesgs",
  "deviceInfoMesgs",
  "sportMesgs",
  "sourceMesgs",
  "gpsMetadataMesgs",
  "workoutMesgs",
  "workoutSessionMesgs",
  "workoutStepMesgs",
  "courseMesgs",
  "coursePointMesgs",
  "developerDataIdMesgs",
  "fieldDescriptionMesgs",
] as const;

const STANDARD_MESSAGE_GROUP_SET = new Set<string>(STANDARD_MESSAGE_GROUPS);
const KNOWN_FILE_EXTENSIONS = new Set([
  "fit",
  "gpx",
  "tcx",
  "csv",
  "json",
  "zip",
  "txt",
  "xml",
]);

const TAB_SET = new Set<string>([
  "overview",
  "3d_route",
  "charts",
  "fit_messages",
]);

const INTERACTION_TYPES = new Set<string>([
  "tab_viewed",
  "overview_details_toggled",
  "overview_messages_toggled",
  "overview_group_jump",
  "retry_parse",
  "integrity_warning_shown",
  "repair_entry_clicked",
  "export_menu_opened",
  "message_group_selected",
  "message_group_searched",
  "unknown_fields_toggled",
  "message_page_changed",
  "locked_hint_shown",
  "lock_toggled",
  "view_reset",
  "view_mode_toggled",
  "camera_gesture",
  "theme_changed",
  "color_mode_changed",
  "relief_adjusted",
  "settings_sheet_toggled",
  "profile_scrub",
  "metric_toggled",
  "unit_changed",
  "axis_changed",
  "touch_zoom_toggled",
  "chart_zoom_applied",
  "chart_zoom_failed",
  "chart_zoom_reset",
  "chart_scrub",
  "poster_opened",
  "poster_closed",
  "poster_theme_changed",
  "poster_aspect_changed",
  "poster_privacy_trim_changed",
]);

const ALLOWED_STRING_ENUMS: Record<string, ReadonlySet<string>> = {
  lang: new Set(SUPPORTED_LOCALES),
  locale: new Set(SUPPORTED_LOCALES),
  entry_source: new Set(["inspect_file", "try_sample_fit", "handoff_fit"]),
  input_method: new Set(["picker", "drop", "sample", "handoff"]),
  action: new Set([
    "select_file",
    "reselect_file",
    "inspect_file",
    "try_sample_fit",
    "handoff_fit",
    "export_result",
    "export_poster",
    "first_download_dialog",
    "footer_promo",
    "locked_hint_shown",
    "lock_toggled",
    "view_reset",
    "view_mode_toggled",
    "camera_gesture",
    "theme_changed",
    "color_mode_changed",
    "relief_adjusted",
    "settings_sheet_toggled",
    "profile_scrub",
    "metric_toggled",
    "unit_changed",
    "axis_changed",
    "touch_zoom_toggled",
    "chart_zoom_applied",
    "chart_zoom_failed",
    "chart_zoom_reset",
    "chart_scrub",
    "poster_opened",
    "poster_closed",
    "poster_theme_changed",
    "poster_aspect_changed",
    "poster_privacy_trim_changed",
  ]),
  tab: TAB_SET,
  previous_tab: TAB_SET,
  initial_tab: TAB_SET,
  open_mode: new Set(["auto", "manual"]),
  viz_type: new Set([
    "route_3d",
    "elevation_profile",
    "multi_metric_chart",
    "route_poster",
  ]),
  renderer: new Set(["threejs", "svg", "canvas", "fallback"]),
  visualization_status: new Set(["ready", "webgl_unavailable", "unavailable"]),
  interaction_type: INTERACTION_TYPES,
  export_format: new Set(["json", "csv", "tcx", "gpx", "png"]),
  export_scope: new Set([
    "toolbar_menu",
    "message_group_header",
    "route_poster",
  ]),
  cta_placement: new Set(["post_conversion_prompt", "tool_footer"]),
  cta_source: new Set([
    "first_download_dialog",
    "footer_promo",
    "parse_failure_alert",
    "workbench_integrity_banner",
  ]),
  destination: new Set(["app_home"]),
  reason: new Set(["close_button", "escape", "outside_click", "cta_click"]),
  dismiss_reason: new Set([
    "close_button",
    "escape",
    "outside_click",
    "cta_click",
  ]),
  error_code: new Set([
    "file_missing",
    "file_too_large",
    "file_type_unsupported",
    "invalid_file",
    "parse_failed",
    "export_failed",
    "worker_unavailable",
    "request_failed",
    "unknown",
  ]),
  error_category: new Set([
    "validation",
    "handoff",
    "invalid_fit",
    "no_messages",
    "file_read",
    "worker",
    "sample_load",
    "decode",
    "export",
    "poster_export",
  ]),
  reason_code: new Set([
    "file_type_unsupported",
    "file_too_large",
    "empty_file_list",
    "handoff_missing",
    "picker_canceled",
  ]),
  stage: new Set([
    "selection",
    "reading",
    "parsing",
    "sample_load",
    "visualization",
    "export",
  ]),
  file_extension: new Set([...KNOWN_FILE_EXTENSIONS, "other", "none"]),
  file_size_bucket: new Set([
    "0_100kb",
    "100kb_1mb",
    "1mb_5mb",
    "5mb_25mb",
    "over_25mb",
  ]),
  duration_bucket: new Set([
    "lt_100ms",
    "100_500ms",
    "500_2000ms",
    "2000_5000ms",
    "gte_5000ms",
  ]),
  point_count_bucket: new Set([
    "0",
    "1_500",
    "501_1500",
    "1501_5000",
    "over_5000",
  ]),
  record_count_bucket: new Set([
    "0",
    "1_500",
    "501_2000",
    "2001_10000",
    "over_10000",
  ]),
  message_group_count_bucket: new Set(["0", "1_5", "6_15", "over_15"]),
  sport: new Set([
    "running",
    "trail_running",
    "cycling",
    "swimming",
    "walking",
    "hiking",
    "multisport",
    "fitness_equipment",
    "generic",
    "other",
    "unknown",
  ]),
  theme_id: new Set(["animeCel", "mangaInk"]),
  color_mode: new Set(["route", "pace", "heartRate", "power", "grade"]),
  view_mode: new Set(["oblique3d", "topDown2d"]),
  terrain_source: new Set(["synthetic", "terrarium"]),
  relief_bucket: new Set(["1x", "1_2x", "2_3x", "3_4.5x", "over_4.5x"]),
  aspect_ratio: new Set(["16:9", "4:5", "9:16"]),
  privacy_trim_bucket: new Set(["0m", "1_100m", "101_200m", "201_500m"]),
  metric_key: new Set([
    "pace",
    "speed",
    "altitude",
    "heartRate",
    "power",
    "cadence",
    "grade",
    "temperature",
  ]),
  unit_system: new Set(["km", "mi"]),
  axis: new Set(["elapsed", "distance", "index"]),
  input_modality: new Set(["mouse", "touch", "keyboard"]),
  zoom_method: new Set(["drag", "keyboard"]),
  reset_source: new Set(["button", "double_click", "escape"]),
  state: new Set([
    "expanded",
    "collapsed",
    "locked",
    "unlocked",
    "added",
    "removed",
    "enabled",
    "disabled",
    "shown",
    "hidden",
    "opened",
  ]),
  direction: new Set(["prev", "next"]),
  trigger_source: new Set(["upload_button", "workbench_reset"]),
  warning_source: new Set([
    "parse_failure_alert",
    "workbench_integrity_banner",
  ]),
  message_group: new Set([
    ...STANDARD_MESSAGE_GROUPS,
    "other_standard",
    "unprofiled",
  ]),
};

const ALLOWED_BOOLEAN_KEYS = new Set<string>([
  "has_handoff_param",
  "has_existing_file",
  "preserved_previous_file",
  "is_reselect",
  "is_retry",
  "integrity_passed",
  "has_decoder_errors",
  "has_gps",
  "has_elevation",
  "has_charts",
  "has_unknown_data",
  "is_first_download",
  "privacy_trim_enabled",
  "has_matches",
  "search_cleared",
]);

type SafeProperties = Record<string, string | number | boolean>;

export function safeFitViewerProperties(
  input: Record<string, unknown>,
): SafeProperties {
  const result: SafeProperties = {};

  for (const [key, allowed] of Object.entries(ALLOWED_STRING_ENUMS)) {
    const value = input[key];
    if (typeof value === "string" && allowed.has(value)) {
      result[key] = value;
    }
  }

  for (const key of ALLOWED_BOOLEAN_KEYS) {
    const value = input[key];
    if (typeof value === "boolean") {
      result[key] = value;
    }
  }

  if (
    typeof input.duration_ms === "number" &&
    Number.isFinite(input.duration_ms)
  ) {
    result.duration_ms = Math.round(
      Math.max(0, Math.min(300_000, input.duration_ms)),
    );
  }

  if (
    typeof input.file_size_mb === "number" &&
    Number.isFinite(input.file_size_mb)
  ) {
    const clamped = Math.max(0, Math.min(1000, input.file_size_mb));
    result.file_size_mb = Number(clamped.toFixed(2));
  }

  if (
    typeof input.metric_count === "number" &&
    Number.isFinite(input.metric_count)
  ) {
    result.metric_count = Math.round(
      Math.max(0, Math.min(3, input.metric_count)),
    );
  }

  return result;
}

export function toAnalyticsFitTab(
  tab: "overview" | "map" | "chart" | "messages",
): FitViewerTab {
  if (tab === "map") return "3d_route";
  if (tab === "chart") return "charts";
  if (tab === "messages") return "fit_messages";
  return "overview";
}

export function sanitizeFitFileExtension(
  fileName: string | null | undefined,
): string {
  if (typeof fileName !== "string") return "none";
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot < 0 || lastDot === fileName.length - 1) return "none";
  const ext = fileName
    .slice(lastDot + 1)
    .trim()
    .toLowerCase();
  if (!ext) return "none";
  return KNOWN_FILE_EXTENSIONS.has(ext) ? ext : "other";
}

export function bucketFitFileSize(bytes: number): string {
  const safeBytes = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  if (safeBytes < 100 * 1024) return "0_100kb";
  if (safeBytes < 1024 * 1024) return "100kb_1mb";
  if (safeBytes < 5 * 1024 * 1024) return "1mb_5mb";
  if (safeBytes <= 25 * 1024 * 1024) return "5mb_25mb";
  return "over_25mb";
}

export function safeFitFileProperties(
  file: Pick<File, "name" | "size"> | null | undefined,
): {
  file_extension: string;
  file_size_mb: number;
  file_size_bucket: string;
} | null {
  if (!file) return null;
  const safeSize = Number.isFinite(file.size) ? Math.max(0, file.size) : 0;
  return {
    file_extension: sanitizeFitFileExtension(file.name),
    file_size_mb: Number((safeSize / 1024 / 1024).toFixed(2)),
    file_size_bucket: bucketFitFileSize(safeSize),
  };
}

export function bucketDurationMs(ms: number): string {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (safe < 100) return "lt_100ms";
  if (safe < 500) return "100_500ms";
  if (safe < 2000) return "500_2000ms";
  if (safe < 5000) return "2000_5000ms";
  return "gte_5000ms";
}

export function bucketPointCount(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, count) : 0;
  if (safe <= 0) return "0";
  if (safe <= 500) return "1_500";
  if (safe <= 1500) return "501_1500";
  if (safe <= 5000) return "1501_5000";
  return "over_5000";
}

export function bucketRecordCount(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, count) : 0;
  if (safe <= 0) return "0";
  if (safe <= 500) return "1_500";
  if (safe <= 2000) return "501_2000";
  if (safe <= 10000) return "2001_10000";
  return "over_10000";
}

export function bucketMessageGroupCount(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, count) : 0;
  if (safe <= 0) return "0";
  if (safe <= 5) return "1_5";
  if (safe <= 15) return "6_15";
  return "over_15";
}

export function bucketReliefExaggeration(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(1, value) : 1;
  if (safe <= 1.05) return "1x";
  if (safe <= 2) return "1_2x";
  if (safe <= 3) return "2_3x";
  if (safe <= 4.5) return "3_4.5x";
  return "over_4.5x";
}

export function bucketPrivacyTrimMeters(meters: number): string {
  const safe = Number.isFinite(meters) ? Math.max(0, meters) : 0;
  if (safe <= 0) return "0m";
  if (safe <= 100) return "1_100m";
  if (safe <= 200) return "101_200m";
  return "201_500m";
}

export function sanitizeFitSport(
  sport: string | null | undefined,
  subSport?: string | null | undefined,
): string {
  const s = typeof sport === "string" ? sport.trim().toLowerCase() : "";
  const sub =
    typeof subSport === "string" ? subSport.trim().toLowerCase() : "";
  if (!s) return "unknown";
  if (s === "running" && sub === "trail") return "trail_running";
  if (s === "running") return "running";
  if (s === "cycling") return "cycling";
  if (s === "swimming") return "swimming";
  if (s === "walking") return "walking";
  if (s === "hiking") return "hiking";
  if (s === "multisport" || s === "transition") return "multisport";
  if (s === "fitness_equipment") return "fitness_equipment";
  if (s === "generic") return "generic";
  return "other";
}

export function sanitizeFitMessageGroup(
  groupKey: string | null | undefined,
  profileDefined: boolean,
): string {
  if (typeof groupKey === "string" && STANDARD_MESSAGE_GROUP_SET.has(groupKey)) {
    return groupKey;
  }
  return profileDefined ? "other_standard" : "unprofiled";
}

export function classifyFitParseError(
  cause: unknown,
  stage: "reading" | "parsing" | "sample_load" | "export",
): { error_code: ToolErrorCode; error_category: FitViewerErrorCategory } {
  if (stage === "sample_load") {
    return { error_code: "request_failed", error_category: "sample_load" };
  }
  if (stage === "export") {
    return { error_code: "export_failed", error_category: "export" };
  }
  const code = cause instanceof Error ? cause.message : "";
  if (code === "INVALID_FIT") {
    return { error_code: "invalid_file", error_category: "invalid_fit" };
  }
  if (code === "NO_MESSAGES") {
    return { error_code: "invalid_file", error_category: "no_messages" };
  }
  if (
    code === "WORKER_TERMINATED" ||
    (typeof Worker === "undefined" && stage === "parsing")
  ) {
    return { error_code: "worker_unavailable", error_category: "worker" };
  }
  if (stage === "reading") {
    return { error_code: "parse_failed", error_category: "file_read" };
  }
  return { error_code: "parse_failed", error_category: "decode" };
}

export function buildFitViewerAppUrl({
  lang,
  ctaSource,
}: {
  lang: string;
  ctaSource: "first_download_dialog" | "footer_promo";
}): string {
  const safeLang = (SUPPORTED_LOCALES as readonly string[]).includes(lang)
    ? lang
    : "en";
  const ctaPlacement =
    ctaSource === "first_download_dialog"
      ? "post_conversion_prompt"
      : "tool_footer";
  const url = new URL(
    `/${encodeURIComponent(safeLang)}/calendar`,
    "https://app.trainingload.ai",
  );
  url.searchParams.set("from", "docs-tool");
  url.searchParams.set("tool", FIT_VIEWER_TOOL_ID);
  url.searchParams.set("cta", ctaPlacement);
  url.searchParams.set("utm_source", "docs_tool");
  url.searchParams.set("utm_medium", "tool_cta");
  url.searchParams.set("utm_campaign", FIT_VIEWER_TOOL_ID);
  url.searchParams.set("utm_content", ctaSource);
  url.searchParams.set("ref", FIT_VIEWER_TOOL_ID);
  return url.toString();
}

export function trackFitViewerEvent(
  name: ToolEventName,
  properties: Record<string, unknown> = {},
): void {
  try {
    trackToolEvent(
      name,
      FIT_VIEWER_TOOL_ID,
      safeFitViewerProperties(properties) as Parameters<
        typeof trackToolEvent
      >[2],
    );
  } catch {
    // Analytics must never interrupt the user path.
  }
}

export function trackFitViewerFirstDownloadPrompt(
  eventName: FitFirstDownloadPromptEvent,
  properties: Record<string, unknown> = {},
): void {
  try {
    trackMarketingEvent(eventName, {
      event_schema_version: TOOL_ANALYTICS_SCHEMA_VERSION,
      tool_id: FIT_VIEWER_TOOL_ID,
      ...safeFitViewerProperties(properties),
    });
  } catch {
    // Analytics must never interrupt the user path.
  }
}

export function createIntentDeduper() {
  const seen = new Set<string>();
  return {
    claim(key: string): boolean {
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
    reset(key?: string): void {
      if (key === undefined) {
        seen.clear();
      } else {
        seen.delete(key);
      }
    },
  };
}

export function createEpisodeGuard<T extends string>() {
  const active = new Set<T>();
  return {
    enter(modality: T): boolean {
      if (active.has(modality)) return false;
      active.add(modality);
      return true;
    },
    clear(modality?: T): void {
      if (modality === undefined) {
        active.clear();
      } else {
        active.delete(modality);
      }
    },
  };
}
