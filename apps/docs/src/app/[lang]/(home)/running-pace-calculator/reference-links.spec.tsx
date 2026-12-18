// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import ja from "@trainingloadai/messages/docs/ja.json";
import { RunningPaceCalculatorClient } from "./client";
import { readPaceCalculatorInputs } from "./share-inputs";

const copy = ja.runningPaceCalculator.client;
const legacy =
  "?solve=time&race=half&unit=km&pu=km&chart=marathon&split=0&h=&m=&s=&pm=5&ps=00&d=#splits";
const input = (name: string) =>
  document.querySelector<HTMLInputElement>(`#pace-${name}`)!;
const finish = () =>
  document.querySelector("#splits tbody tr:last-child td:last-child")
    ?.textContent;
const button = (label: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (el) => el.textContent === label,
  )!;
const click = async (el: HTMLElement) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    el.click();
  });

let root: ReturnType<typeof createRoot> | undefined;
const share = vi
  .fn<(data: ShareData) => Promise<void>>()
  .mockResolvedValue(undefined);

async function load(url: string) {
  if (root) await act(async () => root!.unmount());
  history.replaceState(null, "", url);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("navigator", { ...navigator, share });
  const initial = readPaceCalculatorInputs(
    Object.fromEntries(new URLSearchParams(location.search)),
    "ja",
  );
  const container = document.createElement("div");
  document.body.replaceChildren(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <NextIntlClientProvider locale="ja" messages={ja} timeZone="UTC">
        <RunningPaceCalculatorClient lang="ja" initialInputs={initial} />
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {
    window.dispatchEvent(new Event("hashchange"));
  });
}

async function shareAndReload() {
  share.mockClear();
  await click(button(copy.scorecard.copyLink));
  const url = share.mock.calls[0][0].url!;
  await load(url);
}

function expectPrintedSplits(race: string, time: string) {
  const elapsed = (doc: Document, selector: string) =>
    Array.from(doc.querySelectorAll(selector), (el) => el.textContent);
  act(() => button(copy.chart.band.printBand).click());
  const frame = document.querySelector("iframe")!;
  frame.contentWindow!.focus = vi.fn();
  frame.contentWindow!.print = vi.fn();
  const doc = frame.contentDocument!;
  expect(doc.querySelector(".band-head .title")?.textContent).toBe(
    `${race} · ${time}`,
  );
  expect(elapsed(doc, ".band-body tbody tr td:last-child")).toEqual(
    elapsed(document, "#splits tbody tr td:last-child"),
  );
}

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  history.replaceState(null, "", "/");
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it.each([
  [legacy, "half", "marathon", 43, "3:30:59"],
  [
    "?race=marathon&chart=half&pm=5&ps=00#splits",
    "marathon",
    "half",
    22,
    "1:45:29",
  ],
  ["?race=half&chart=5k&pm=5#splits", "half", "5k", 5, "25:00"],
  ["?race=marathon&pm=5#splits", "marathon", "marathon", 43, "3:30:59"],
  ["?race=half&chart=bad&pm=5#splits", "half", "half", 22, "1:45:29"],
  ["?race=oops&chart=marathon&pm=5#splits", "5k", "marathon", 43, "3:30:59"],
  ["/#splits", "half", "half", 22, "1:50:00"],
] as const)(
  "preserves legacy chart and original URL on load %s",
  async (url, race, chart, count, time) => {
    await load(url);
    expect(document.querySelectorAll("#splits tbody tr").length).toBe(count);
    expect(finish()).toBe(time);
    expect(location.search + location.hash).toBe(url.replace(/^\//, ""));
    await shareAndReload();
    expect(new URLSearchParams(location.search).get("chart")).toBe(chart);
    expect(new URLSearchParams(location.search).get("race")).toBe(race);
    expect(document.querySelectorAll("#splits tbody tr").length).toBe(count);
    expect(finish()).toBe(time);
    expectPrintedSplits(copy.presets[chart], time);
  },
);

const gpsOption = (seconds: number) =>
  document.querySelectorAll<HTMLButtonElement>(
    `#splits [aria-label="${ja.paceReferenceTables.client.gps}"] button[role="radio"]`,
  )[seconds / 30];

it("retains the GPS selection and original goal over share, reload and repeated changes", async () => {
  await load(legacy);
  const form = document.querySelector("form")!;
  form.scrollIntoView = vi.fn();
  await click(
    document.querySelector<HTMLButtonElement>(
      "[aria-labelledby=pace-targets] tbody tr:nth-child(6) button",
    )!,
  );
  expect(finish()).toBe("4:00:00");
  await click(gpsOption(30));
  expect(finish()).toBe("3:59:30");
  await shareAndReload();
  expect(gpsOption(30).getAttribute("aria-checked")).toBe("true");
  expect(finish()).toBe("3:59:30");
  expect(new URLSearchParams(location.search).get("h")).toBe("4");
  expectPrintedSplits(copy.presets.marathon, "3:59:30");
  for (const [seconds, time] of [
    [60, "3:59:00"],
    [30, "3:59:30"],
    [0, "4:00:00"],
  ] as const) {
    await click(gpsOption(seconds));
    await load(location.href);
    await shareAndReload();
    expect(gpsOption(seconds).getAttribute("aria-checked")).toBe("true");
    expect(finish()).toBe(time);
    expectPrintedSplits(copy.presets.marathon, time);
  }
});

it("does not apply a missing or invalid GPS selection to an old or malformed link", async () => {
  for (const gps of ["", "&gps=1000", "&gps=-30", "&gps=30s"]) {
    await load(legacy.replace("#", gps + "#"));
    expect(gpsOption(0).getAttribute("aria-checked")).toBe("true");
    expect(finish()).toBe("3:30:59");
  }
});

it("keeps a valid standalone 5k chart and ignores an unusable custom distance", async () => {
  await load("?chart=5k#splits");
  expect(finish()).toBe("26:04");
  await load("?race=half&chart=custom&pm=5#splits");
  expect(finish()).toBe("1:45:29");
  await shareAndReload();
  expect(new URLSearchParams(location.search).get("chart")).toBe("half");
});

it.each([
  ["marathon", "5", "00", 30, "3:30:29"],
  ["half", "10", "00", 30, "3:30:29"],
  ["marathon", "11", "40", 60, "8:11:17"],
] as const)(
  "rounds the half-second GPS target consistently for %s at %s:%s",
  async (chart, pm, ps, gps, expected) => {
    await load(
      `?solve=time&race=${chart}&chart=${chart}&pm=${pm}&ps=${ps}&gps=${gps}#splits`,
    );
    expect(finish()).toBe(expected);
    await click(button(copy.comparison.tabMatrix));
    const table = document.querySelector<HTMLTableElement>(
      "#pace-comparison table",
    )!;
    const current = table.querySelector<HTMLTableCellElement>(
      "th[data-current-pace]",
    )!.cellIndex;
    const row = Array.from(table.tBodies[0].rows).find(
      (r) => r.cells[0].textContent === copy.presets[chart],
    )!;
    expect(row.cells[current].textContent).toBe(expected);
    await click(button(copy.comparison.tabSplits));
    await shareAndReload();
    expectPrintedSplits(copy.presets[chart], expected);
  },
);

it("keeps a legacy half-second chart through margin and negative split strategy changes", async () => {
  await load(legacy);
  const strategy = copy.chart.strategy;
  for (const [margin, preset, expected] of [
    [30, strategy.presetMildNegative, "3:30:29"],
    [60, strategy.presetStrongNegative, "3:29:59"],
    [0, strategy.presetEven, "3:30:59"],
  ] as const) {
    await click(gpsOption(margin));
    await click(button(preset));
    expect(finish()).toBe(expected);
    await shareAndReload();
    const params = new URLSearchParams(location.search);
    expect(params.get("race")).toBe("half");
    expect(params.get("chart")).toBe("marathon");
    expect(finish()).toBe(expected);
    expectPrintedSplits(copy.presets.marathon, expected);
  }
});

it("updates immediately when editing hours in Calculate Pace mode without a Calculate button", async () => {
  await load("/");
  const hours = input("hours");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(hours, "2");
    hours.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(finish()).toBe("2:50:00");
});
