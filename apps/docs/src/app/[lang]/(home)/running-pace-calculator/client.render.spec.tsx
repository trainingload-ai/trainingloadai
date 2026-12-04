import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { RunningPaceCalculatorClient } from "./client";
import { parsePaceCalculatorQuery } from "@/lib/running-pace";

describe("running pace calculator shared results", () => {
  it.each([
    ["?solve=pace&race=5k&m=20", 5000, 1200],
    ["?solve=pace&race=half&h=2&m=0", 21098, 7200],
    ["?solve=distance&m=40&pm=5&ps=0", 8000, 2400],
  ])("preserves the result of a legacy link: %s", (query, distance, time) => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <RunningPaceCalculatorClient
          lang="en"
          initialInputs={parsePaceCalculatorQuery(query)}
        />
      </NextIntlClientProvider>,
    );
    const href = html.match(/href="([^"]*vdot-calculator[^"]*)"/)?.[1];
    const params = new URL(href!.replaceAll("&amp;", "&"), "https://example.test")
      .searchParams;
    expect(params.get("d")).toBe(String(distance));
    expect(params.get("t")).toBe(String(time));
  });
});
