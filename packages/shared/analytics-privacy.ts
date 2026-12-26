// The browser transport adds its own fields after capture. Rebuild from known
// dimensions at the last possible boundary, including automatic exceptions.
type Fields = Record<string, unknown>;
export const analyticsLocales = "en de fr es pt-BR it ko ja zh zh-hant".split(
  " ",
);
const roots = new Set(
  "home today analysis competitions dashboard day heart-rate map me pace pmc power routes usage features alternatives rpe-scale login signup onboarding auth oauth activities activity calendar plans plan workouts workout health recovery metrics fitness performance settings account ai-coach coach mcp exercise-library pricing subscription billing tools blog docs releases download training-plans privacy terms terms-and-conditions trust contact about api users user charts providers third-party imports v2 jobs notifications".split(
    " ",
  ),
);
const children = new Set(
  "complete consent mcp connections providers profile billing plans calendar import upload export sync history summary sleep recovery workouts fit macos".split(
    " ",
  ),
);
export function analyticsPath(
  value: unknown,
  extraRoots: readonly string[] = [],
) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//")
  )
    return undefined;
  const segments = value.split(/[?#]/, 1)[0].split("/").filter(Boolean);
  const locale = analyticsLocales.includes(segments[0])
    ? segments.shift()
    : undefined;
  const [root, child, rest] = segments;
  const parts = locale ? [locale] : [];
  if (root)
    parts.push(roots.has(root) || extraRoots.includes(root) ? root : "other");
  if (child) parts.push(children.has(child) ? child : ":id");
  if (rest) parts.push(":id");
  return "/" + parts.join("/");
}

export const analyticsUuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function isAnalyticsIdentity(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (analyticsUuid.test(value) ||
      /^(?:[a-zA-Z0-9]{32}|c[a-z0-9]{24}|usr_[a-zA-Z0-9_]{4,60}|user-\d+)$/.test(
        value,
      ))
  );
}

export function isAnalyticsRequestId(value: unknown) {
  return (
    typeof value === "string" &&
    (analyticsUuid.test(value) ||
      /^(?:mob|web)-[a-z0-9]{7,10}-[a-z0-9]{1,5}-[a-z0-9]{8}$/.test(value))
  );
}

export function enumProperties(
  input: Fields,
  allowed: Record<string, readonly string[]>,
  booleans: readonly string[] = [],
) {
  const out: Record<string, string | boolean> = {};
  for (const [key, choices] of Object.entries(allowed)) {
    const value = input[key];
    if (typeof value === "string" && choices.includes(value)) out[key] = value;
  }
  for (const key of booleans) {
    const value = input[key];
    if (typeof value === "boolean") out[key] = value;
  }
  return out;
}

const attribution = {
  utm_source:
    "google bing baidu duckduckgo newsletter docs docs_tool blog facebook reddit instagram linkedin youtube github chatgpt twitter x partner".split(
      " ",
    ),
  utm_medium:
    "organic referral social cpc display paid paid-social paid_social ppc email newsletter tool_cta".split(
      " ",
    ),
  utm_campaign: ["launch", "spring", "fit_file_viewer"],
  utm_content: ["first_download_dialog", "footer_promo", "hero", "footer"],
  ref: ["docs", "blog", "www", "fit_file_viewer"],
};
// Use the same channel allowlist at redirect, session, signup and SDK exit.
export function analyticsCampaign(get: (name: string) => unknown) {
  const fields: Partial<Record<keyof typeof attribution, string>> = {};
  for (const key of Object.keys(attribution) as (keyof typeof attribution)[]) {
    const value = get(key);
    if (typeof value === "string" && attribution[key].includes(value))
      fields[key] = value;
  }
  return fields;
}

function channelFields(input: Fields) {
  // Never copy a URL, even after removing its query. Dynamic segments may be private.
  const fields: Fields = analyticsCampaign((key) => input[key]);
  try {
    if (typeof input.$current_url === "string") {
      const params = new URL(input.$current_url).searchParams;
      Object.assign(
        fields,
        analyticsCampaign((key) => params.get(key)),
      );
      for (const key of ["gclid", "msclkid", "fbclid"])
        if (params.has(key)) fields["has_" + key] = true;
    }
  } catch {
    /* Attribution is optional. */
  }
  return fields;
}

// Webpack uses static route names and encoded dynamic *placeholders*, never
// the actual page's slug. Do not accept arbitrary directory names or escapes.
const docsPageChunks = new Set(
  "10k-training-plan 10k-training-plan/improve 10k-training-plan/target 404 5k-to-10k-training-plan 5k-training-plan 5k-training-plan/intermediate age-grading-calculator ai-coach ai-coach/[coach] ai-half-marathon-training-plan ai-marathon-training-plan ai-training-plan alternatives altitude-pace-calculator best-efforts brick-workout carb-loading-calculator combine-fit-files combine-gpx-files contact converter cooper-test-calculator couch-to-10k-training-plan couch-to-5k-training-plan cp-ftp-lthr-estimator critical-power-calculator css-calculator custom-zones cycling-calorie-calculator cycling-training-plan daniels-running-formula download effective-vo2max-trend estimate-cp features features/best-efforts features/cp-ftp-lthr-estimator features/custom-zones features/effective-vo2max-trend features/fitness-fatigue-form features/mcp features/mcp/[client] features/pmc-fitness-chart features/power-curve features/power-rankings fit-course-converter fit-file-repair fit-file-viewer fit-to-csv fit-to-gpx fit-to-tcx fit-view fitness-chart fitness-fatigue-form free-ai-workout-review ftp-calculator gpx-converter gpx-to-fit gpx-to-tcx grade-adjusted-pace-calculator half-marathon-training-plan half-marathon-training-plan/improve half-marathon-training-plan/target heart-rate-zones-calculator heat-adjusted-pace-calculator hiking-calorie-calculator ironman-70-3-training-plan ironman-training-plan lactate-curve-calculator lactate-threshold-calculator marathon-training-plan marathon-training-plan/improve marathon-training-plan/target max-heart-rate-calculator olympic-triathlon-training-plan pace-band-generator pace-charts pace-charts/[distance] pace-charts/[distance]/[target] plan pmc-fitness-chart power-curve power-rankings power-zones-calculator pricing privacy race-pace-conversion-chart race-time-predictor race-weight-calculator releases rowing-calorie-calculator rpe-scale running-calorie-calculator running-pace-calculator running-times/1-mile running-times/10k running-times/3-mile running-times/3k running-times/5k running-times/[distance] running-times/half-marathon running-times/marathon stationary-bike-calorie-calculator steps-to-miles-calculator sweat-rate-calculator swim-training-plan swimming-calorie-calculator tcx-to-fit tcx-to-gpx terms-and-conditions tools track-split-calculator training-analysis training-load training-load-calculator treadmill-calorie-calculator treadmill-pace-calculator triathlon-training-plan trust tss-calculator vdot-calculator vdot-training-plan-generator vo2-max-calculator vo2max-calculator walking-calorie-calculator watts-per-kg-calculator workout-editor zone-2-heart-rate-calculator".split(
    " ",
  ),
);
const layoutChunks = new Set(
  "[lang] [lang]/(home) [lang]/[...rest] [lang]/blog [lang]/blog/[...slug] [lang]/docs [lang]/docs/[[...slug]] _global-error _not-found".split(
    " ",
  ),
);
function buildChunk(value: string) {
  if (value.length > 300) return;
  const match =
    /^(?:https:\/\/(?:(?:www|app)\.)?trainingload\.ai)?(\/_next\/static\/chunks\/([^?#\\\s]+))$/.exec(
      value,
    );
  if (!match) return;
  const name = match[2];
  if (
    /^(?:(?:[a-f0-9]+|webpack|framework|main|main-app|polyfills|fit-file-viewer)[.-])?[a-f0-9]{8,32}\.js$/i.test(
      name,
    )
  )
    return match[1];
  if (/^app\/not-found-[a-f0-9]{8,32}\.js$/.test(name)) return match[1];
  if (
    /^next\/dist\/client\/components\/builtin\/(?:global-error|unauthorized|forbidden|app-error|layout)-[a-f0-9]{8,32}\.js$/.test(
      name,
    )
  )
    return match[1];
  const directory =
    /^app\/(.+)\/(?:page|layout|error|loading|not-found|global-error)-[a-f0-9]{8,32}\.js$/.exec(
      name,
    )?.[1];
  if (!directory) return;
  const route = directory.replace(/%5B/gi, "[").replace(/%5D/gi, "]");
  if (
    layoutChunks.has(route) ||
    (route.startsWith("[lang]/(home)/") &&
      docsPageChunks.has(route.slice("[lang]/(home)/".length)))
  )
    return match[1];
}

function safeException(raw: unknown) {
  const item = Array.isArray(raw) ? raw[0] : null;
  const type = [
    "TypeError",
    "ReferenceError",
    "RangeError",
    "SyntaxError",
    "AbortError",
  ].includes(item?.type)
    ? item.type
    : "Error";
  // Retain only immutable build coordinates for source maps, never source,
  // arbitrary filenames, error messages, or stack strings.
  const frames: Fields[] = [];
  if (Array.isArray(item?.stacktrace?.frames)) {
    for (const frame of item.stacktrace.frames.slice(-32)) {
      if (typeof frame?.filename !== "string") continue;
      const filename = buildChunk(frame.filename);
      if (!filename) continue;
      const safe: Fields = { filename };
      for (const key of ["lineno", "colno"])
        if (Number.isSafeInteger(frame[key])) safe[key] = frame[key];
      frames.push(safe);
    }
  }
  return [
    {
      type,
      value: type,
      ...(frames.length ? { stacktrace: { type: "raw", frames } } : {}),
    },
  ];
}

export function safeBrowserProperties(
  input: Fields,
  app: "docs" | "client",
  projectToken?: string,
) {
  const out: Fields = {
    app,
    ...channelFields(input),
    ...enumProperties(
      input,
      {
        locale: analyticsLocales,
        lang: analyticsLocales,
        event_schema_version: ["1.0"],
        boundary: [
          "docs-lang",
          "docs-global",
          "global",
          "root",
          "page",
          "client",
          "client-global",
          "client-locale",
        ],
      },
      ["$is_identified", "$process_person_profile"],
    ),
  };
  if (projectToken && input.token === projectToken) out.token = projectToken;
  for (const key of [
    "distinct_id",
    "$distinct_id",
    "$user_id",
    "$anon_distinct_id",
    "$device_id",
    "$window_id",
    "$session_id",
  ]) {
    if (isAnalyticsIdentity(input[key])) out[key] = input[key];
  }
  if (isAnalyticsRequestId(input.request_id)) out.request_id = input.request_id;
  if (input.$exception_list)
    out.$exception_list = safeException(input.$exception_list);
  if (
    typeof input.app_version === "string" &&
    /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(input.app_version)
  )
    out.app_version = input.app_version;
  return out;
}
