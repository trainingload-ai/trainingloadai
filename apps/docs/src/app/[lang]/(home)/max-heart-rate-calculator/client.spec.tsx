// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import zh from "@trainingloadai/messages/docs/zh.json";
import { MaxHeartRateCalculatorClient } from "./client";

let routeLang = "plan";

vi.mock("next/navigation", () => ({
  useParams: () => ({ lang: routeLang }),
}));

vi.mock("./formula-comparison-chart", () => ({
  FormulaComparisonChart: () => null,
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  routeLang = "plan";
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  history.replaceState(null, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("MaxHeartRateCalculatorClient locale links", () => {
  it.each([
    {
      locale: "en" as const,
      messages: en,
      expectedHref: "/heart-rate-zones-calculator?model=mhr&maxHr=180",
    },
    {
      locale: "zh" as const,
      messages: zh,
      expectedHref: "/zh/heart-rate-zones-calculator?model=mhr&maxHr=180",
    },
  ])(
    "uses NextIntlClientProvider locale=$locale instead of polluted useParams().lang",
    async ({ locale, messages, expectedHref }) => {
      routeLang = "plan";

      await act(async () => {
        root.render(
          <NextIntlClientProvider
            locale={locale}
            messages={messages}
            timeZone="UTC"
          >
            <MaxHeartRateCalculatorClient
              hero={<h1>Max HR</h1>}
              methods={null}
              initialInputs={{
                age: "40",
                sex: "unspecified",
                formula: "default",
                measured: "",
                example: false,
              }}
            />
          </NextIntlClientProvider>,
        );
      });

      const zonesLink = container.querySelector<HTMLAnchorElement>(
        'a[href*="heart-rate-zones-calculator"]',
      );
      expect(zonesLink?.getAttribute("href")).toBe(expectedHref);
      expect(zonesLink?.getAttribute("href")).not.toContain("/plan/");
    },
  );
});
