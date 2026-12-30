import { describe, expect, it } from "vitest";
import {
  isLocalAnalyticsHostname,
  isSelfHostOperationEventName,
  redactAnalyticsText,
  sanitizeAnalyticsUrl,
  toSelfHostGa4OperationName,
} from "@shared/product-analytics";

describe("isLocalAnalyticsHostname", () => {
  it.each([
    "localhost",
    "app.localhost",
    "127.0.0.1",
    "0.0.0.0",
    "192.168.31.131",
    "10.0.0.8",
    "172.16.0.1",
    "172.31.255.254",
    "169.254.1.2",
    "::1",
    "[::1]",
    "fe80::1",
    "fd00::1",
    "trainingload.local",
  ])("treats %s as local", (hostname) => {
    expect(isLocalAnalyticsHostname(hostname)).toBe(true);
  });

  it.each([
    "trainingload.ai",
    "app.trainingload.ai",
    "dev.trainingload.ai",
    "172.15.0.1",
    "172.32.0.1",
  ])("allows analytics on %s", (hostname) => {
    expect(isLocalAnalyticsHostname(hostname)).toBe(false);
  });
});

describe("self-host operation analytics contract", () => {
  it("only accepts fixed operation names", () => {
    expect(isSelfHostOperationEventName("onboarding_started")).toBe(true);
    expect(isSelfHostOperationEventName("activity_123456_opened")).toBe(false);
    expect(isSelfHostOperationEventName("training_value_recorded")).toBe(false);
  });

  it("maps page views to a route-free operation", () => {
    expect(toSelfHostGa4OperationName("$pageview")).toBe("screen_opened");
  });
});

describe("sanitizeAnalyticsUrl", () => {
  it("keeps allowlisted attribution params, strips secrets and hash, and drops poisoned values", () => {
    expect(
      sanitizeAnalyticsUrl(
        "https://www.trainingload.ai/en/tools?utm_source=google&UTM_MEDIUM=cpc&utm_campaign=spring&utm_term=vo2&utm_content=hero&utm_id=42&gclid=g1&fbclid=f1&msclkid=m1&ref=docs&token=tl_mcp_secret&code=abc&email=a@b.com&callbackURL=https://evil.test#section",
      ),
    ).toBe(
      "https://www.trainingload.ai/en/tools?utm_source=google&utm_medium=cpc&utm_campaign=spring&utm_term=vo2&utm_content=hero&utm_id=42&gclid=g1&fbclid=f1&msclkid=m1&ref=docs",
    );
    expect(
      sanitizeAnalyticsUrl(
        "/en/signup?utm_source=athlete@example.com&utm_campaign=sk-proj-1234567890abcdef&ref=safe_partner&state=xyz#frag",
      ),
    ).toBe("/en/signup?ref=safe_partner");
    expect(sanitizeAnalyticsUrl("$direct")).toBe("$direct");
  });

  it("strips embedded credentials, rejects dangerous schemes, and strips query/hash on non-http schemes and bare paths", () => {
    expect(
      sanitizeAnalyticsUrl(
        "https://user:pass@app.trainingload.ai/en?utm_source=x&token=1#frag",
      ),
    ).toBe("https://app.trainingload.ai/en?utm_source=x");
    expect(
      sanitizeAnalyticsUrl(
        "//user:pass@app.trainingload.ai/en?utm_source=x&token=1#frag",
      ),
    ).toBe("//app.trainingload.ai/en?utm_source=x");

    expect(sanitizeAnalyticsUrl("javascript:alert(1)")).toBe("[REDACTED]");
    expect(sanitizeAnalyticsUrl("data:text/html;base64,PHNjcmlwdD4=")).toBe(
      "[REDACTED]",
    );
    expect(sanitizeAnalyticsUrl("vbscript:msgbox(1)")).toBe("[REDACTED]");

    expect(
      sanitizeAnalyticsUrl(
        "trainingload://callback?code=oauth_code&token=secret&state=xyz#frag",
      ),
    ).toBe("trainingload://callback");
    expect(
      sanitizeAnalyticsUrl("android-app://com.foo/bar?q=1#h"),
    ).toBe("android-app://com.foo/bar");
    expect(sanitizeAnalyticsUrl("en/signup?token=secret#frag")).toBe(
      "en/signup",
    );
  });

  it("redacts 3-segment JWTs, %40 emails, %20 Bearer tokens, and checks sensitivity before truncation", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.secret_sig_tail";
    expect(
      sanitizeAnalyticsUrl(
        `https://app.trainingload.ai/cb/${jwt}/alice%40example.com/Bearer%20secret_tok?ref=ok`,
      ),
    ).toBe(
      "https://app.trainingload.ai/cb/[REDACTED_JWT]/[REDACTED_EMAIL]/Bearer%20[REDACTED]?ref=ok",
    );
    expect(redactAnalyticsText(`auth ${jwt} mail bob%40example.com`)).toBe(
      "auth [REDACTED_JWT] mail [REDACTED_EMAIL]",
    );

    const poisonedPastLimit = `${"a".repeat(125)}user@example.com`;
    const poisonedKeyPastLimit = `${"a".repeat(120)} sk-proj-1234567890abcdef`;
    expect(
      sanitizeAnalyticsUrl(
        `https://app.trainingload.ai/en?utm_source=${encodeURIComponent(poisonedPastLimit)}&utm_campaign=${encodeURIComponent(poisonedKeyPastLimit)}&ref=clean`,
      ),
    ).toBe("https://app.trainingload.ai/en?ref=clean");
  });

  it("completes in linear time on pathological email-like inputs without ReDoS", () => {
    const samples = ["a".repeat(50000), `a@${"b.".repeat(20000)}`];
    for (const sample of samples) {
      const start = performance.now();
      const out = redactAnalyticsText(sample);
      const elapsed = performance.now() - start;
      expect(elapsed).toBeLessThan(50);
      expect(out.length).toBeGreaterThan(0);
    }
  });
});
