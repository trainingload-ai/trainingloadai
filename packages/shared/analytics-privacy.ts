// The browser transport adds its own fields after capture. Rebuild from known
// dimensions at the last possible boundary, including automatic exceptions.
type Fields = Record<string, unknown>;
export const analyticsLocales = "en de fr es pt-BR it ko ja zh zh-hant".split(
  " ",
);
const roots = new Set(
  "home today analysis competitions dashboard day heart-rate map me pace pmc power routes usage features alternatives rpe-scale login signup onboarding auth oauth activities activity calendar plans plan workouts workout health recovery metrics fitness performance settings account ai-coach coach mcp exercise-library pricing subscription billing tools blog docs releases download training-plans privacy terms contact about api users user charts providers third-party imports v2 jobs notifications".split(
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
      const match =
        /^(?:https:\/\/(?:www\.|app\.)?trainingload\.ai)?(\/_next\/static\/chunks\/[a-z0-9_-]*[a-f0-9]{8,}\.js)(?:[?#].*)?$/i.exec(
          frame.filename,
        );
      if (!match) continue;
      const safe: Fields = { filename: match[1] };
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
