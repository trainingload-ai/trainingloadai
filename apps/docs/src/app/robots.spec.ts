import { describe, expect, it } from "vitest";
import robots from "./robots";

describe("robots.txt rules", () => {
  it("disallows /cdn-cgi/ for default and major search crawlers", () => {
    const config = robots();
    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];

    for (const agent of ["*", "Googlebot", "Bingbot"]) {
      const rule = rules.find((item) => item.userAgent === agent);
      expect(rule).toBeDefined();
      const disallow = Array.isArray(rule?.disallow)
        ? rule.disallow
        : rule?.disallow
          ? [rule.disallow]
          : [];
      expect(disallow).toContain("/cdn-cgi/");
    }
  });
});
