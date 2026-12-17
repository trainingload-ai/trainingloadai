// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import ja from "@trainingloadai/messages/docs/ja.json";
import zhHant from "@trainingloadai/messages/docs/zh-hant.json";
import zh from "@trainingloadai/messages/docs/zh.json";
import { parsePaceCalculatorQuery } from "@/lib/running-pace";
import { RunningPaceCalculatorClient } from "./client";

it.each([
  ["ja", ja],
  ["zh-hant", zhHant],
  ["zh", zh],
] as const)(
  "fills metric splits, buffer and pace controls from either table in %s",
  async (lang, messages) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("matchMedia", () => ({ matches: lang === "ja" }));
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const copy = messages.runningPaceCalculator.client;
    try {
      const initialInputs = parsePaceCalculatorQuery(
        "?solve=time&race=half&chart=half&unit=mi&pu=mi&pm=8&ps=00",
      );
      await act(async () => {
        root.render(
          <NextIntlClientProvider
            locale={lang}
            messages={messages}
            timeZone="UTC"
          >
            <RunningPaceCalculatorClient
              lang={lang}
              initialInputs={initialInputs}
            />
          </NextIntlClientProvider>,
        );
      });
      expect(container.querySelectorAll("select")).toHaveLength(0);
      const form = container.querySelector("form")!;
      form.scrollIntoView = vi.fn();
      const click = async (node: Element) =>
        act(async () => (node as HTMLElement).click());
      const target = (n: number) =>
        container.querySelector(
          `[aria-labelledby=pace-targets] tbody tr:nth-child(${n}) button`,
        )!;
      const finish = () =>
        container.querySelector("#splits tbody tr:last-child td:last-child")
          ?.textContent;
      const input = (name: string) =>
        container.querySelector<HTMLInputElement>(`#pace-${name}`)!;
      await click(target(6));
      expect(document.activeElement).toBe(form);
      expect(form.scrollIntoView).toHaveBeenCalledWith({
        block: "start",
        behavior: lang === "ja" ? "instant" : "smooth",
      });
      expect(target(6).closest("tr")?.dataset.active).toBe("true");
      expect(target(11).hasAttribute("aria-current")).toBe(false);
      expect(input("hours").value).toBe("4");
      expect(input("minutes").value).toBe("0");
      expect(container.querySelector("#splits tbody tr th")?.textContent).toBe(
        "1 km",
      );
      expect(container.querySelectorAll("#splits tbody tr")).toHaveLength(43);
      expect(container.querySelector("#result")?.textContent).toContain("10.55");
      expect(container.querySelector("#splits")?.textContent).toContain(
        copy.chart.band.downloadPng,
      );
      expect(finish()).toBe("4:00:00");
      expect(parsePaceCalculatorQuery(location.search)).toMatchObject({
        preset: "marathon",
        chart: "marathon",
        distanceUnit: "km",
        paceUnit: "min_per_km",
        hours: "4",
      });
      const radios = Array.from(
        container.querySelectorAll<HTMLButtonElement>('#splits [role="radio"]'),
      );
      await click(
        radios.find(
          (b) => b.textContent === copy.chart.strategy.presetMildNegative,
        )!,
      );
      expect(finish()).toBe("4:00:00");
      expect(parsePaceCalculatorQuery(location.search).splitStrategy).toBe(
        -1.5,
      );
      await click(radios.find((b) => b.textContent?.startsWith("30"))!);
      expect(finish()).toBe("3:59:30");
      await click(radios.find((b) => b.textContent?.startsWith("60"))!);
      expect(finish()).toBe("3:59:00");
      await click(target(11));
      expect(finish()).toBe("2:00:00");
      expect(container.querySelectorAll("#splits tbody tr")).toHaveLength(22);
      expect(target(11).getAttribute("aria-current")).toBe("true");

      const pace = container.querySelector(
        "[aria-labelledby=pace-equivalents] tbody tr:nth-child(11) button",
      )!;
      await click(pace);
      expect(pace.getAttribute("aria-current")).toBe("true");
      expect(container.querySelector("#result")?.textContent).toContain("10.00");
      expect(finish()).toBe("2:06:35");
    } finally {
      await act(async () => root.unmount());
      container.remove();
      history.replaceState(null, "", "/");
      vi.unstubAllGlobals();
    }
  },
);
