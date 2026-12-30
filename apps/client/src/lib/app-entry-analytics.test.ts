import { describe, expect, it } from "vitest";
import { buildUnauthenticatedRedirectLocation } from "@/lib/request-path-header";
import {
  APP_SESSION_STARTED_STORAGE_KEY,
  buildAppSessionStartedProperties,
  buildSignUpAttribution,
  createAppSessionStartClaimer,
  readSignUpAttribution,
  rememberSignUpAttribution,
  resolveAppEntrySource,
} from "@/lib/app-entry-analytics";
import { buildToolAppUrl } from "@shared/product-analytics";

function source(
  url: string,
  referrer = "",
  origin = "https://app.trainingload.ai",
) {
  const parsed = new URL(url, origin);
  return resolveAppEntrySource({
    searchParams: parsed.searchParams,
    referrer,
    origin,
  });
}

describe("app entry analytics", () => {
  it("retains the measured lactate tool through signup attribution", () => {
    const entryUrl = new URL(
      buildToolAppUrl({
        locale: "zh",
        toolId: "lactate_curve_calculator",
        ctaPlacement: "result",
        destination: "signup",
      }),
    );
    const entry = buildAppSessionStartedProperties({
      pathname: entryUrl.pathname,
      authenticated: false,
      searchParams: entryUrl.searchParams,
      referrer: "https://www.trainingload.ai/zh/lactate-curve-calculator",
      origin: entryUrl.origin,
    });
    expect(entry.source_tool_id).toBe("lactate_curve_calculator");
    expect(entry.cta_placement).toBe("result");
    expect(buildSignUpAttribution(entry)).toMatchObject({
      signup_source: "docs_tool",
      tool_name: "lactate_curve_calculator",
    });
    expect([...entryUrl.searchParams.keys()].sort()).toEqual([
      "cta",
      "from",
      "tool",
    ]);
  });

  it("builds a stable cross-site tool attribution URL", () => {
    const url = new URL(
      buildToolAppUrl({
        locale: "en",
        toolId: "free_ai_workout_review",
        ctaPlacement: "result_sidebar",
        destination: "signup",
      }),
    );

    expect(url.origin).toBe("https://app.trainingload.ai");
    expect(url.pathname).toBe("/en/signup");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      from: "docs-tool",
      tool: "free_ai_workout_review",
      cta: "result_sidebar",
    });
  });

  it("classifies known docs entries without exposing raw query values", () => {
    expect(
      source(
        "/en?from=docs-tool&tool=free_ai_workout_review&cta=result_sidebar",
      ),
    ).toBe("docs_tool");
    expect(source("/en/ai-coach?from=docs-ai-coach")).toBe("docs");

    const properties = buildAppSessionStartedProperties({
      pathname: "/en/signup",
      authenticated: false,
      searchParams: new URLSearchParams(
        "from=docs-tool&tool=free_ai_workout_review&cta=result_sidebar&email=private@example.com",
      ),
      referrer: "https://www.trainingload.ai/tool?user=private",
      origin: "https://app.trainingload.ai",
    });

    expect(properties).toEqual({
      event_schema_version: "1.0",
      landing_path: "/en/signup",
      auth_state: "anonymous",
      entry_source: "docs_tool",
      source_tool_id: "free_ai_workout_review",
      cta_placement: "result_sidebar",
    });
    expect(JSON.stringify(properties)).not.toContain("private");
  });

  it("drops unknown tool and CTA values instead of forwarding them", () => {
    const properties = buildAppSessionStartedProperties({
      pathname: "/en/signup",
      authenticated: true,
      searchParams: new URLSearchParams(
        "from=docs-tool&tool=attacker-controlled&cta=anything",
      ),
      referrer: "",
      origin: "https://app.trainingload.ai",
    });

    expect(properties).toEqual({
      event_schema_version: "1.0",
      landing_path: "/en/signup",
      auth_state: "authenticated",
      entry_source: "docs_tool",
      source_tool_id: undefined,
      cta_placement: undefined,
    });
  });

  it("persists only the first safe signup attribution for an auth redirect", () => {
    const storage = new Map<string, string>();
    const sessionStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    };
    const entry = buildAppSessionStartedProperties({
      pathname: "/en/signup",
      authenticated: false,
      searchParams: new URLSearchParams(
        "from=docs-tool&tool=activity_file_converter_gpx-to-fit&cta=result",
      ),
      referrer: "https://trainingload.ai/en/gpx-to-fit",
      origin: "https://app.trainingload.ai",
    });

    rememberSignUpAttribution(buildSignUpAttribution(entry), sessionStorage);
    rememberSignUpAttribution(
      {
        signup_source: "direct",
        source_context: "other",
        source_page: "/should-not-replace",
      },
      sessionStorage,
    );

    expect(readSignUpAttribution(sessionStorage)).toEqual({
      cta_name: "start_free",
      signup_source: "docs_tool",
      source_context: "tool_result",
      source_tool_id: "activity_file_converter_gpx-to-fit",
      cta_placement: "result",
      source_page: "/en/signup",
      tool_name: "gpx_to_fit",
    });
  });

  it("classifies campaigns and referrers with explicit precedence", () => {
    expect(source("/?utm_medium=email")).toBe("email");
    expect(source("/?utm_medium=paid_social")).toBe("paid");
    expect(source("/?utm_source=partner")).toBe("campaign");
    expect(source("/", "https://www.google.com/search?q=training")).toBe(
      "organic",
    );
    expect(source("/", "https://example.com/article?id=1")).toBe("referral");
    expect(source("/", "https://app.trainingload.ai/en/calendar")).toBe(
      "internal",
    );
    expect(source("/", "")).toBe("direct");
    expect(source("/", "not a url")).toBe("unknown");
  });

  it("claims a browser session once and persists the marker", () => {
    const claim = createAppSessionStartClaimer();
    const storage = new Map<string, string>();
    const sessionStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    };

    expect(claim(sessionStorage)).toBe(true);
    expect(storage.get(APP_SESSION_STARTED_STORAGE_KEY)).toBe("1");
    expect(claim(sessionStorage)).toBe(false);
  });

  it("falls back to an in-memory guard when sessionStorage is blocked", () => {
    const claim = createAppSessionStartClaimer();
    const blockedStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };

    expect(claim(blockedStorage)).toBe(true);
    expect(claim(blockedStorage)).toBe(false);
  });
});

it.each(["app_home", "ai_coach"] as const)(
  "carries %s tool origin through the actual login redirect",
  (destination) => {
    const original = new URL(
      buildToolAppUrl({
        locale: "en",
        toolId: "activity_file_converter_fit-to-csv",
        ctaPlacement: "result_sidebar",
        destination,
      }),
    );
    const login = new URL(
      buildUnauthenticatedRedirectLocation({
        locale: "en",
        isSelfHost: false,
        requestPath: original.pathname + original.search + "&secret=PRIVATE",
      }),
      original.origin,
    );
    const entry = buildAppSessionStartedProperties({
      pathname: login.pathname,
      searchParams: login.searchParams,
      authenticated: false,
      origin: original.origin,
      referrer: "",
    });
    expect(entry).toMatchObject({
      entry_source: "docs_tool",
      source_tool_id: "activity_file_converter_fit-to-csv",
      cta_placement: "result_sidebar",
    });
    expect(buildSignUpAttribution(entry)).toMatchObject({
      signup_source: "docs_tool",
      tool_name: "fit_to_csv",
      source_context: "tool_result",
      cta_placement: "result_sidebar",
    });
    expect(JSON.stringify(entry)).not.toContain("PRIVATE");
  },
);

it.each([
  ["result", "tool_result"],
  ["tool_footer", "tool_page"],
])(
  "keeps only known campaign fields and separates %s after login",
  (placement, context) => {
    const login = new URL(
      buildUnauthenticatedRedirectLocation({
        locale: "en",
        isSelfHost: false,
        requestPath:
          "/en/?from=docs-tool&tool=fit_file_viewer&cta=" +
          placement +
          "&utm_source=docs_tool&utm_medium=tool_cta&utm_campaign=fit_file_viewer&utm_content=footer_promo&ref=fit_file_viewer&token=PRIVATE&gclid=PRIVATE&utm_term=PRIVATE",
      }),
      "https://app.trainingload.ai",
    );
    const entry = buildAppSessionStartedProperties({
      pathname: login.pathname,
      searchParams: login.searchParams,
      authenticated: false,
      origin: login.origin,
      referrer: "",
    });
    const channel = {
      utm_source: "docs_tool",
      utm_medium: "tool_cta",
      utm_campaign: "fit_file_viewer",
      utm_content: "footer_promo",
      ref: "fit_file_viewer",
    };
    expect(login.href).not.toContain("PRIVATE");
    expect(Object.fromEntries(login.searchParams)).toMatchObject(channel);
    expect(entry).toMatchObject({
      ...channel,
      entry_source: "docs_tool",
      cta_placement: placement,
    });
    expect(buildSignUpAttribution(entry)).toMatchObject({
      ...channel,
      source_context: context,
      signup_source: "docs_tool",
    });
  },
);

it("drops untrusted campaign values and foreign nested callbacks", () => {
  const login = buildUnauthenticatedRedirectLocation({
    locale: "en",
    isSelfHost: false,
    requestPath:
      "/en/?from=docs-tool&tool=fit_file_viewer&cta=tool_footer&utm_source=PRIVATE",
  });
  expect(login).not.toContain("PRIVATE");
  const entry = buildAppSessionStartedProperties({
    pathname: "/en/login",
    origin: "https://app.trainingload.ai",
    authenticated: false,
    referrer: "",
    searchParams: new URLSearchParams({
      callbackURL:
        "//not-the-app.invalid/?from=docs-tool&tool=fit_file_viewer&cta=result",
    }),
  });
  expect(entry.entry_source).toBe("direct");
  expect(entry.source_tool_id).toBeUndefined();
});

it.each(["/", "/en", "/en/calendar"])(
  "keeps only supported signup channels via %s",
  (route) => {
    for (const [from, entry_source] of [
      ["docs-ai-coach", "docs"],
      ["docs-running-coach", "docs"],
      ["", "paid"],
    ]) {
      const origin = "https://app.trainingload.ai";
      const query = new URL(
        buildUnauthenticatedRedirectLocation({
          requestPath:
            route +
            "?from=" +
            from +
            "&utm_medium=cpc&utm_source=google&ref=www&utm_campaign=CANARY",
          locale: "en",
          isSelfHost: false,
        }),
        origin,
      ).searchParams;
      const entry = buildAppSessionStartedProperties({
        pathname: "/en/login",
        authenticated: false,
        referrer: "",
        origin,
        searchParams: query,
      });
      expect(entry).toMatchObject({
        entry_source,
        utm_medium: "cpc",
        utm_source: "google",
        ref: "www",
      });
      expect(buildSignUpAttribution(entry)).toMatchObject({
        signup_source: entry_source,
        utm_source: "google",
        ref: "www",
      });
      expect(JSON.stringify(entry)).not.toContain("CANARY");
    }
  },
);
it.each([
  "//other.invalid/",
  "/\\other.invalid/",
  "https://other.invalid/",
  "javascript:alert(1)",
  "/%2f%2fother.invalid/",
])("rejects a foreign channel in %s", (callback) => {
  const result = buildAppSessionStartedProperties({
    pathname: "/en/login",
    origin: "https://app.trainingload.ai",
    referrer: "",
    authenticated: false,
    searchParams: new URLSearchParams({
      callbackURL: callback + "?from=docs-ai-coach&utm_medium=cpc",
    }),
  });
  expect(result.entry_source).toBe("direct");
  expect(result.utm_medium).toBeUndefined();
});
