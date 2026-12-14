// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { HeatAdjustedPaceClient } from "./client";

let root: Root;
let container: HTMLDivElement;

function stubBrowserGlobals() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}

async function renderClient(search = "") {
  window.history.replaceState(
    { preserved: true },
    "",
    `/heat-adjusted-pace-calculator${search}`,
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <HeatAdjustedPaceClient />
      </NextIntlClientProvider>,
    );
  });
}

async function typeInto(id: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function blurInput(id: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    input.focus();
    input.blur();
  });
}

async function choose(groupLabel: string, optionLabel: string) {
  const group = container.querySelector(`[aria-label="${groupLabel}"]`)!;
  const button = Array.from(
    group.querySelectorAll<HTMLButtonElement>("button"),
  ).find((btn) => btn.textContent === optionLabel)!;
  await act(async () => button.click());
}

beforeEach(() => {
  stubBrowserGlobals();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("HeatAdjustedPaceClient interactions", () => {
  it("prefills 8:00/mi at 80°F and 70% RH and renders dew point, combined index, slowdown, zones, and HR/RPE links", async () => {
    await renderClient();

    expect(
      container.querySelector('[data-testid="adjusted-pace-value"]')
        ?.textContent,
    ).toBe("8:21 /mi");
    expect(
      container.querySelector('[data-testid="slowdown-pct-value"]')
        ?.textContent,
    ).toBe("+4.4%");
    expect(
      container.querySelector('[data-testid="dew-point-value"]')?.textContent,
    ).toBe("69.3°F");
    expect(
      container.querySelector('[data-testid="combined-index-value"]')
        ?.textContent,
    ).toBe("149.3°F");
    expect(
      container.querySelector('[data-testid="risk-tier-value"]')?.textContent,
    ).toBe("Moderate–High Heat");

    for (const zone of ["easy", "marathon", "threshold", "interval"]) {
      expect(
        container.querySelector(`[data-testid="zone-row-${zone}"]`),
      ).not.toBeNull();
    }

    expect(
      container.querySelector('a[href="/heart-rate-zones-calculator"]'),
    ).not.toBeNull();
    expect(container.querySelector('a[href="/rpe-scale"]')).not.toBeNull();
    expect(
      container.querySelector('a[href="/running-pace-calculator"]'),
    ).not.toBeNull();
  });

  it("applies weather presets and renders Extreme Heat Caution banner when combined index > 170°F", async () => {
    await renderClient();

    const extremeBtn = container.querySelector<HTMLButtonElement>(
      '[data-preset="extreme-heat"]',
    )!;
    await act(async () => extremeBtn.click());

    expect(extremeBtn.getAttribute("aria-pressed")).toBe("true");
    expect(
      container.querySelector('[data-testid="extreme-heat-banner"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="risk-tier-value"]')?.textContent,
    ).toBe("Extreme Heat Caution");

    const coolBtn = container.querySelector<HTMLButtonElement>(
      '[data-preset="cool-race"]',
    )!;
    await act(async () => coolBtn.click());
    expect(
      container.querySelector('[data-testid="slowdown-pct-value"]')
        ?.textContent,
    ).toBe("+0.0%");
    expect(
      container.querySelector('[data-testid="adjusted-pace-value"]')
        ?.textContent,
    ).toBe("8:00 /mi");
    expect(
      container.querySelector('[data-testid="extreme-heat-banner"]'),
    ).toBeNull();
  });

  it("applies 0.75x slowdown when toggling Heat-Acclimated (10–14 days)", async () => {
    await renderClient();
    expect(
      container.querySelector('[data-testid="slowdown-pct-value"]')
        ?.textContent,
    ).toBe("+4.4%");

    await choose("Heat acclimation status", "Heat-Acclimated (10–14 days)");
    expect(
      container.querySelector('[data-testid="slowdown-pct-value"]')
        ?.textContent,
    ).toBe("+3.3%");
    expect(
      container.querySelector('[data-testid="adjusted-pace-value"]')
        ?.textContent,
    ).toBe("8:16 /mi");
  });

  it("switches to Mode 2 (Temp + Dew Point) and gates dewPoint > temp errors strictly on blur", async () => {
    await renderClient();
    await choose("Weather input mode", "Temp + Dew Point");

    const dpInput = () =>
      container.querySelector<HTMLInputElement>("#heat-dew-point-input")!;
    const dpError = () => container.querySelector("#heat-dew-point-error");

    expect(dpInput().value).toBe("69.3");

    // Typing dew point > temp (85 > 80) should NOT show error before blur
    await typeInto("heat-dew-point-input", "85");
    expect(dpError()).toBeNull();
    expect(dpInput().getAttribute("aria-invalid")).toBe("false");
    expect(dpInput().getAttribute("aria-describedby")).toBeNull();

    // Blur commits validation error and syncs aria-invalid / aria-describedby
    await blurInput("heat-dew-point-input");
    expect(dpError()?.textContent).toBe(
      en.heatAdjustedPaceCalculator.client.errors.dewPointExceedsTemp,
    );
    expect(dpInput().getAttribute("aria-invalid")).toBe("true");
    expect(dpInput().getAttribute("aria-describedby")).toBe(
      "heat-dew-point-error",
    );

    // Recovering valid dew point clears error immediately
    await typeInto("heat-dew-point-input", "72");
    expect(dpError()).toBeNull();
    expect(dpInput().getAttribute("aria-invalid")).toBe("false");
    expect(
      container.querySelector('[data-testid="combined-index-value"]')
        ?.textContent,
    ).toBe("152.0°F");
  });

  it("clamps boundary values cleanly across °F/°C and min/mi / min/km toggles without blanking results", async () => {
    await renderClient();
    const adjustedText = () =>
      container.querySelector('[data-testid="adjusted-pace-value"]')
        ?.textContent;

    // Temperature upper boundary in °C (49°C) -> toggle to °F clamps to 120°F and keeps results populated
    await choose("Temperature unit", "°C");
    await typeInto("heat-temp-input", "49");
    await blurInput("heat-temp-input");
    expect(container.querySelector("#heat-temp-error")).toBeNull();
    expect(adjustedText()).not.toBe("—");

    await choose("Temperature unit", "°F");
    expect(
      container.querySelector<HTMLInputElement>("#heat-temp-input")?.value,
    ).toBe("120");
    expect(container.querySelector("#heat-temp-error")).toBeNull();
    expect(adjustedText()).not.toBe("—");

    // Pace lower boundary in min/km (2:30/km) -> toggle to min/mi clamps cleanly to 4:02/mi
    await choose("Pace unit", "min/km");
    await typeInto("heat-pace-min-input", "2");
    await typeInto("heat-pace-sec-input", "30");
    await blurInput("heat-pace-sec-input");
    expect(container.querySelector("#heat-pace-error")).toBeNull();
    expect(adjustedText()).toContain("/km");

    await choose("Pace unit", "min/mi");
    expect(
      container.querySelector<HTMLInputElement>("#heat-pace-min-input")?.value,
    ).toBe("4");
    expect(
      container.querySelector<HTMLInputElement>("#heat-pace-sec-input")?.value,
    ).toBe("02");
    expect(adjustedText()).toContain("/mi");
  });

  it("hydrates and serializes URL query parameters while preserving window.history.state", async () => {
    await renderClient("?mode=dp&tu=C&pu=km&p=300&t=30&dp=20&acc=1");

    expect(
      container.querySelector<HTMLInputElement>("#heat-temp-input")?.value,
    ).toBe("30");
    expect(
      container.querySelector<HTMLInputElement>("#heat-dew-point-input")?.value,
    ).toBe("20");
    expect(
      container.querySelector('[data-testid="adjusted-pace-value"]')
        ?.textContent,
    ).toBe("5:11 /km");

    await typeInto("heat-dew-point-input", "22");
    expect(window.location.search).toContain("dp=22");
    expect(window.location.search).toContain("acc=1");
    expect(window.history.state).toEqual({ preserved: true });
  });
});
