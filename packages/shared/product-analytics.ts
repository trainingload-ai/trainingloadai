export const PRODUCT_ANALYTICS_SCHEMA_VERSION = "1.0";

// Production previews are often started with `next start`, so NODE_ENV alone
// cannot distinguish a real deployment from a developer's machine. Keep local
// and private-network traffic out of the production analytics property unless
// the deployment explicitly opts in.
export const LOCAL_ANALYTICS_HOSTNAME_PATTERN =
  /^(?:localhost|.+\.localhost|0\.0\.0\.0|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|169\.254(?:\.\d{1,3}){2}|::1|f[cd][0-9a-f:]*|fe[89ab][0-9a-f:]*)$/i;

export function isLocalAnalyticsHostname(hostname: string) {
  const normalized = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return (
    normalized.endsWith(".local") ||
    LOCAL_ANALYTICS_HOSTNAME_PATTERN.test(normalized)
  );
}

export function resolveGa4MeasurementId(value: string | null | undefined) {
  const candidate = value?.trim().toUpperCase();
  return candidate && /^G-[A-Z0-9]+$/.test(candidate) ? candidate : null;
}

export const ATTRIBUTION_QUERY_ALLOWLIST = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "gclid",
  "fbclid",
  "msclkid",
  "ref",
]);

const ATTRIBUTION_VALUE_MAX_LENGTH = 128;
const SENSITIVE_BEARER_PATTERN =
  /\bBearer(?:[ \t\r\n]|%20)+[A-Za-z0-9._~+/=-]+/i;
const SENSITIVE_BEARER_GLOBAL_PATTERN =
  /\b(Bearer)(?:[ \t\r\n]|%20)+[A-Za-z0-9._~+/=-]+/gi;
const SENSITIVE_MCP_PAT_PATTERN = /\btl_mcp_[A-Za-z0-9._-]+/i;
const SENSITIVE_MCP_PAT_GLOBAL_PATTERN = /\btl_mcp_[A-Za-z0-9._-]+/gi;
const SENSITIVE_SK_KEY_PATTERN = /\bsk-(?:proj-|ant-)?[A-Za-z0-9._-]{8,}/i;
const SENSITIVE_SK_KEY_GLOBAL_PATTERN =
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9._-]{8,}/gi;
const SENSITIVE_PLATFORM_KEY_PATTERN =
  /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|ph[cx]_[A-Za-z0-9._-]{8,}|AKIA[A-Z0-9]{16})\b/;
const SENSITIVE_PLATFORM_KEY_GLOBAL_PATTERN =
  /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|ph[cx]_[A-Za-z0-9._-]{8,}|AKIA[A-Z0-9]{16})\b/g;
const SENSITIVE_JWT_PATTERN =
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+)?/;
const SENSITIVE_JWT_GLOBAL_PATTERN =
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+)?/g;
const DANGEROUS_SCHEME_PATTERN = /^(?:javascript|data|vbscript):/i;
const ENCODED_EMAIL_DELIMITERS = new Set(["20", "2f", "3a", "3d", "26", "3f"]);
const EMAIL_LOCAL_MAX_LENGTH = 64;
const EMAIL_DOMAIN_MAX_LENGTH = 255;
const EMAIL_TLD_PATTERN = /^[A-Za-z]{2,63}$/;

function isEmailLocalChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 46 ||
    code === 95 ||
    code === 43 ||
    code === 45 ||
    code === 37
  );
}

function isEmailDomainChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 46 ||
    code === 45
  );
}

function isEncodedDelimiterAt(text: string, percentIndex: number): boolean {
  if (percentIndex < 0 || percentIndex + 2 >= text.length) return false;
  if (text.charCodeAt(percentIndex) !== 37) return false;
  return ENCODED_EMAIL_DELIMITERS.has(
    text.slice(percentIndex + 1, percentIndex + 3).toLowerCase(),
  );
}

function isUrlBoundaryChar(code: number): boolean {
  return (
    code <= 32 ||
    code === 34 || // "
    code === 39 || // '
    code === 41 // )
  );
}

function isRouteStartDelimiter(code: number): boolean {
  return (
    code <= 32 ||
    code === 34 || // "
    code === 39 || // '
    code === 40 || // (
    code === 61 || // =
    code === 58 // :
  );
}

/**
 * Linear-time email redactor supporting both literal `@` and `%40`.
 * Bounds backward/forward scanning per separator to eliminate backtracking ReDoS.
 */
function redactEmailsLinear(text: string): string {
  if (!text.includes("@") && !text.includes("%40")) return text;

  const parts: string[] = [];
  let lastEmit = 0;
  let i = 0;

  while (i < text.length) {
    let sepLen = 0;
    if (text.charCodeAt(i) === 64) {
      sepLen = 1;
    } else if (
      text.charCodeAt(i) === 37 &&
      text.charCodeAt(i + 1) === 52 &&
      text.charCodeAt(i + 2) === 48
    ) {
      sepLen = 3;
    }
    if (sepLen === 0) {
      i += 1;
      continue;
    }

    const localFloor = Math.max(lastEmit, i - EMAIL_LOCAL_MAX_LENGTH);
    let start = i;
    while (start > localFloor) {
      if (start >= 3 && isEncodedDelimiterAt(text, start - 3)) {
        break;
      }
      if (!isEmailLocalChar(text.charCodeAt(start - 1))) break;
      start -= 1;
    }
    // Trim leading percent-encoded delimiters or dots.
    while (
      start < i &&
      (text.charCodeAt(start) === 46 || isEncodedDelimiterAt(text, start))
    ) {
      start += text.charCodeAt(start) === 46 ? 1 : 3;
    }
    // Prevent standalone stray `%` from pulling unrelated text into local part.
    while (
      start < i &&
      text.charCodeAt(start) === 37 &&
      !/^%[0-9A-Fa-f]{2}/.test(text.slice(start, start + 3))
    ) {
      start += 1;
    }

    const domainStart = i + sepLen;
    const domainLimit = Math.min(
      text.length,
      domainStart + EMAIL_DOMAIN_MAX_LENGTH,
    );
    let end = domainStart;
    while (end < domainLimit && isEmailDomainChar(text.charCodeAt(end))) {
      end += 1;
    }
    while (end > domainStart && text.charCodeAt(end - 1) === 46) {
      end -= 1;
    }

    const local = text.slice(start, i);
    const domain = text.slice(domainStart, end);
    const dotIndex = domain.lastIndexOf(".");
    const tld = dotIndex > 0 ? domain.slice(dotIndex + 1) : "";
    const validDomain =
      dotIndex > 0 &&
      !domain.startsWith(".") &&
      !domain.includes("..") &&
      EMAIL_TLD_PATTERN.test(tld);

    if (local.length > 0 && validDomain) {
      parts.push(text.slice(lastEmit, start), "[REDACTED_EMAIL]");
      lastEmit = end;
      i = end;
      continue;
    }

    i += sepLen;
  }

  if (lastEmit === 0) return text;
  parts.push(text.slice(lastEmit));
  return parts.join("");
}

/**
 * Single-pass linear stripper for inline `http(s)://...` and root/route `/...`
 * query strings and `#hash` fragments in free-form log or error text.
 */
export function stripInlineUrlQueriesAndHashes(input: string): string {
  if (!input.includes("?") && !input.includes("#")) return input;

  const parts: string[] = [];
  let lastEmit = 0;
  let i = 0;

  while (i < input.length) {
    const ch = input.charCodeAt(i);
    const isHttpCandidate =
      (ch === 104 || ch === 72) && /^https?:\/\//i.test(input.slice(i, i + 8));

    if (isHttpCandidate) {
      let j = i + (input.charCodeAt(i + 4) === 58 ? 7 : 8);
      while (j < input.length) {
        const code = input.charCodeAt(j);
        if (isUrlBoundaryChar(code) || code === 63 || code === 35) break;
        j += 1;
      }
      if (
        j < input.length &&
        (input.charCodeAt(j) === 63 || input.charCodeAt(j) === 35)
      ) {
        let k = j + 1;
        while (k < input.length && !isUrlBoundaryChar(input.charCodeAt(k))) {
          k += 1;
        }
        parts.push(input.slice(lastEmit, j));
        lastEmit = k;
        i = k;
        continue;
      }
      i = j;
      continue;
    }

    if (
      ch === 47 &&
      (i === 0 || isRouteStartDelimiter(input.charCodeAt(i - 1)))
    ) {
      let j = i + 1;
      while (j < input.length) {
        const code = input.charCodeAt(j);
        if (isUrlBoundaryChar(code) || code === 63 || code === 35) break;
        j += 1;
      }
      if (
        j < input.length &&
        (input.charCodeAt(j) === 63 || input.charCodeAt(j) === 35)
      ) {
        let k = j + 1;
        while (k < input.length && !isUrlBoundaryChar(input.charCodeAt(k))) {
          k += 1;
        }
        parts.push(input.slice(lastEmit, j));
        lastEmit = k;
        i = k;
        continue;
      }
      i = j;
      continue;
    }

    i += 1;
  }

  if (lastEmit === 0) return input;
  parts.push(input.slice(lastEmit));
  return parts.join("");
}

function hasSensitivePattern(value: string): boolean {
  return (
    SENSITIVE_BEARER_PATTERN.test(value) ||
    SENSITIVE_MCP_PAT_PATTERN.test(value) ||
    SENSITIVE_SK_KEY_PATTERN.test(value) ||
    SENSITIVE_PLATFORM_KEY_PATTERN.test(value) ||
    SENSITIVE_JWT_PATTERN.test(value) ||
    redactEmailsLinear(value) !== value
  );
}

function scrubUrlPathSegments(pathname: string): string {
  return redactEmailsLinear(
    pathname
      .replace(SENSITIVE_BEARER_GLOBAL_PATTERN, "$1 [REDACTED]")
      .replace(SENSITIVE_MCP_PAT_GLOBAL_PATTERN, "tl_mcp_[REDACTED]")
      .replace(SENSITIVE_SK_KEY_GLOBAL_PATTERN, "sk-[REDACTED]")
      .replace(SENSITIVE_PLATFORM_KEY_GLOBAL_PATTERN, "[REDACTED_KEY]")
      .replace(SENSITIVE_JWT_GLOBAL_PATTERN, "[REDACTED_JWT]"),
  );
}

export function redactAnalyticsText(input: string): string {
  return scrubUrlPathSegments(stripInlineUrlQueriesAndHashes(input));
}

function filterAttributionSearchParams(rawSearch: string): string {
  if (!rawSearch) return "";
  const input = new URLSearchParams(rawSearch);
  const kept = new URLSearchParams();
  for (const [rawKey, rawVal] of input.entries()) {
    const key = rawKey.trim().toLowerCase();
    if (!ATTRIBUTION_QUERY_ALLOWLIST.has(key)) continue;
    const trimmedVal = rawVal.trim();
    if (!trimmedVal || hasSensitivePattern(trimmedVal)) continue;
    kept.append(key, trimmedVal.slice(0, ATTRIBUTION_VALUE_MAX_LENGTH));
  }
  const serialized = kept.toString();
  return serialized ? `?${serialized}` : "";
}

function stripEmbeddedCredentialsFallback(url: string): string {
  return url.replace(/^([a-z][a-z0-9+.-]*:\/\/|\/\/)[^/@?#]+@/i, "$1");
}

/**
 * Strips `#hash`, embedded credentials, and non-allowlisted query parameters
 * while keeping safe campaign attribution parameters (`utm_*`, `gclid`,
 * `fbclid`, `msclkid`, `ref`) on `http(s)` URLs and root-relative paths.
 */
export function sanitizeAnalyticsUrl(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("$")) return value;

  if (DANGEROUS_SCHEME_PATTERN.test(trimmed)) {
    return "[REDACTED]";
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      parsed.username = "";
      parsed.password = "";
      parsed.hash = "";
      parsed.pathname = scrubUrlPathSegments(parsed.pathname);
      parsed.search = filterAttributionSearchParams(parsed.search);
      return parsed.toString();
    } catch {
      const withoutHash = trimmed.split("#", 1)[0] ?? trimmed;
      const [base = "", query = ""] = withoutHash.split("?", 2);
      return `${scrubUrlPathSegments(stripEmbeddedCredentialsFallback(base))}${filterAttributionSearchParams(query)}`;
    }
  }

  if (trimmed.startsWith("//")) {
    try {
      const parsed = new URL(`https:${trimmed}`);
      parsed.username = "";
      parsed.password = "";
      parsed.hash = "";
      parsed.pathname = scrubUrlPathSegments(parsed.pathname);
      parsed.search = filterAttributionSearchParams(parsed.search);
      return `//${parsed.host}${parsed.pathname}${parsed.search}`;
    } catch {
      const withoutHash = trimmed.split("#", 1)[0] ?? trimmed;
      const [base = "", query = ""] = withoutHash.split("?", 2);
      return `${scrubUrlPathSegments(stripEmbeddedCredentialsFallback(base))}${filterAttributionSearchParams(query)}`;
    }
  }

  if (trimmed.startsWith("/")) {
    const withoutHash = trimmed.split("#", 1)[0] ?? trimmed;
    const [pathPart = "/", query = ""] = withoutHash.split("?", 2);
    return `${scrubUrlPathSegments(pathPart)}${filterAttributionSearchParams(query)}`;
  }

  const withoutHash = trimmed.split("#", 1)[0] ?? trimmed;
  const withoutQuery = withoutHash.split("?", 1)[0] ?? withoutHash;
  return scrubUrlPathSegments(stripEmbeddedCredentialsFallback(withoutQuery));
}

// Self-host analytics has a deliberately smaller contract than the managed
// product. Only these fixed operation names may leave the browser. Call-site
// properties are never forwarded, so training values, record identifiers,
// routes, account details, and AI content cannot accidentally become event
// parameters.
export const SELF_HOST_OPERATION_EVENT_NAMES = [
  "$pageview",
  "ai_consent_decided",
  "ai_consent_reminder_opened",
  "ai_consent_reminder_viewed",
  "ai_consent_step_viewed",
  "auth_completed",
  "calendar_opened",
  "checkout_started",
  "login_failed",
  "login_started",
  "onboarding_completed",
  "onboarding_failed",
  "onboarding_import_uploaded",
  "onboarding_provider_connection_failed",
  "onboarding_provider_connection_started",
  "onboarding_started",
  "onboarding_step_completed",
  "onboarding_step_viewed",
  "signup_completed",
  "signup_failed",
  "signup_otp_failed",
  "signup_otp_requested",
  "signup_otp_sent",
  "signup_started",
] as const;

export type SelfHostOperationEventName =
  (typeof SELF_HOST_OPERATION_EVENT_NAMES)[number];

const selfHostOperationEventNameSet = new Set<string>(
  SELF_HOST_OPERATION_EVENT_NAMES,
);

export function isSelfHostOperationEventName(
  value: string,
): value is SelfHostOperationEventName {
  return selfHostOperationEventNameSet.has(value);
}

export function toSelfHostGa4OperationName(
  eventName: SelfHostOperationEventName,
) {
  if (eventName === "$pageview") return "screen_opened";
  if (eventName === "signup_completed") return "sign_up";
  if (eventName === "checkout_started") return "begin_checkout";
  return eventName;
}

export const RUNNING_STANDARD_TOOL_IDS = {
  "1k": "running_standards_1k",
  "1-mile": "running_standards_1_mile",
  "1-5-mile": "running_standards_1_5_mile",
  "3k": "running_standards_3k",
  "2-mile": "running_standards_2_mile",
  "3-mile": "running_standards_3_mile",
  "5k": "running_standards_5k",
  "5-mile": "running_standards_5_mile",
  "10k": "running_standards_10k",
  "10-mile": "running_standards_10_mile",
  "half-marathon": "running_standards_half_marathon",
  marathon: "running_standards_marathon",
} as const;

const BASE_TOOL_IDS = [
  "running_calorie_calculator",
  "altitude_pace_calculator",
  "heat_adjusted_pace_calculator",
  "steps_to_miles_calculator",
  "treadmill_pace_calculator",
  "pace_charts",
  "triathlon_training_plan",
  "brick_workout",
  ...Object.values(RUNNING_STANDARD_TOOL_IDS),
  "age_grading_calculator",
  "carb_loading_calculator",
  "cooper_test_calculator",
  "cycling_calorie_calculator",
  "hiking_calorie_calculator",
  "ironman_training_plan_scheduler",
  "race_pace_conversion_chart",
  "race_weight_calculator",
  "rowing_calorie_calculator",
  "stationary_bike_calorie_calculator",
  "sweat_rate_calculator",
  "swimming_calorie_calculator",
  "track_split_calculator",
  "treadmill_calorie_calculator",
  "walking_calorie_calculator",
  "watts_per_kg_calculator",
  "lactate_curve_calculator",
  "activity_file_converter",
  "critical_power_calculator",
  "css_calculator",
  "fit_course_converter",
  "fit_file_viewer",
  "free_ai_workout_review",
  "ftp_calculator",
  "heart_rate_zones_calculator",
  "lactate_threshold_calculator",
  "max_heart_rate_calculator",
  "power_zones_calculator",
  "race_time_predictor",
  "running_pace_calculator",
  "training_load_calculator",
  "tss_calculator",
  "vdot_calculator",
  "vdot_plan_generator",
  "vo2_max_calculator",
  "workout_editor",
  "zone_2_heart_rate_calculator",
] as const;

const CONVERTER_DIRECTION_TOOL_IDS = [
  "activity_file_converter_fit-to-csv",
  "activity_file_converter_fit-to-gpx",
  "activity_file_converter_gpx-to-fit",
  "activity_file_converter_tcx-to-gpx",
  "activity_file_converter_gpx-to-tcx",
  "activity_file_converter_fit-to-tcx",
  "activity_file_converter_tcx-to-fit",
] as const;

export const PRODUCT_ANALYTICS_TOOL_IDS = [
  ...BASE_TOOL_IDS,
  ...CONVERTER_DIRECTION_TOOL_IDS,
] as const;

export type ProductAnalyticsToolId =
  | (typeof BASE_TOOL_IDS)[number]
  | `activity_file_converter_${string}`;

export function toGa4ToolName(toolId: string | null | undefined) {
  if (!toolId) return undefined;
  if (toolId === "activity_file_converter") return "file_converter";
  if (toolId.startsWith("activity_file_converter_")) {
    return toolId.slice("activity_file_converter_".length).replaceAll("-", "_");
  }
  return toolId;
}

export const TOOL_CTA_PLACEMENTS = [
  "bottom_signup",
  "post_conversion_prompt",
  "result",
  "result_sidebar",
  "tool_footer",
] as const;

export type ToolCtaPlacement = (typeof TOOL_CTA_PLACEMENTS)[number];

export const TOOL_APP_DESTINATIONS = [
  "ai_coach",
  "app_home",
  "plan_import",
  "plan_create",
  "signup",
] as const;

export type ToolAppDestination = (typeof TOOL_APP_DESTINATIONS)[number];

const toolIdSet = new Set<string>(PRODUCT_ANALYTICS_TOOL_IDS);
const ctaPlacementSet = new Set<string>(TOOL_CTA_PLACEMENTS);

export function isProductAnalyticsToolId(
  value: string | null | undefined,
): value is ProductAnalyticsToolId {
  return Boolean(value && toolIdSet.has(value));
}

export function isToolCtaPlacement(
  value: string | null | undefined,
): value is ToolCtaPlacement {
  return Boolean(value && ctaPlacementSet.has(value));
}

export function buildToolAppUrl({
  locale,
  toolId,
  ctaPlacement,
  destination,
  intent,
}: {
  locale: string;
  toolId: ProductAnalyticsToolId;
  ctaPlacement: ToolCtaPlacement;
  destination: Exclude<ToolAppDestination, "plan_import">;
  intent?: "training-plan";
}) {
  const destinationPath = {
    ai_coach: "ai-coach",
    app_home: "",
    plan_create: "plans/create",
    signup: "signup",
  }[destination];
  const url = new URL(
    `/${encodeURIComponent(locale)}/${destinationPath}`,
    "https://app.trainingload.ai",
  );

  url.searchParams.set("from", "docs-tool");
  url.searchParams.set("tool", toolId);
  url.searchParams.set("cta", ctaPlacement);
  if (intent) url.searchParams.set("intent", intent);

  return url.toString();
}

export function toolSourceContext(placement: unknown) {
  return placement === "result" ||
    placement === "result_sidebar" ||
    placement === "post_conversion_prompt"
    ? "tool_result"
    : "tool_page";
}

export {
  analyticsCampaign,
  analyticsLocales,
  analyticsPath,
  enumProperties,
  isAnalyticsIdentity,
  isAnalyticsRequestId,
  safeBrowserProperties,
} from "./analytics-privacy";
export { browserConsent } from "./browser-consent";
