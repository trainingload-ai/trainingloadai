// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { AltitudePaceClient } from "./client";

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
    `/altitude-pace-calculator${search}`,
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <AltitudePaceClient />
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

describe("AltitudePaceClient interactions", () => {
  it("prefills Denver 5,280 ft 10K 45:00 with exact outputs and keeps default URL clean", async () => {
    await renderClient();

    expect(window.location.search).toBe("");
    expect(window.history.state).toEqual({ preserved: true });

    expect(
      container.querySelector('[data-testid="primary-result-value"]')
        ?.textContent,
    ).toBe("46:40");
    expect(
      container.querySelector('[data-testid="primary-result-sub"]')
        ?.textContent,
    ).toContain("+1:40");
    expect(
      container.querySelector('[data-testid="primary-result-sub"]')
        ?.textContent,
    ).toContain("4:40 /km");
    expect(
      container.querySelector('[data-testid="primary-result-sub"]')
        ?.textContent,
    ).toContain("7:31 /mi");
    expect(
      container.querySelector('[data-testid="slowdown-pct-value"]')
        ?.textContent,
    ).toBe("+3.7%");
    expect(
      container.querySelector('[data-testid="vo2-pct-value"]')?.textContent,
    ).toBe("94.6%");
    expect(
      container.querySelector('[data-testid="vdot-value"]')?.textContent,
    ).toBe("45.3");

    for (const dist of ["5k", "10k", "half", "marathon"]) {
      expect(
        container.querySelector(`[data-testid="distance-row-${dist}"]`),
      ).not.toBeNull();
    }

    expect(
      container.querySelector('a[href="/heat-adjusted-pace-calculator"]'),
    ).not.toBeNull();
  });

  it("converts Altitude -> Sea Level and switches between Race Time and Pace modes cleanly", async () => {
    await renderClient();

    await choose("Conversion direction", "Altitude → Sea Level");
    await typeInto("altitude-race-min-input", "46");
    await typeInto("altitude-race-sec-input", "40");
    await blurInput("altitude-race-sec-input");

    expect(
      container.querySelector('[data-testid="primary-result-value"]')
        ?.textContent,
    ).toBe("45:00");
    expect(
      container.querySelector('[data-testid="vdot-value"]')?.textContent,
    ).toBe("45.3");

    // Switch to Pace mode and check conversion
    await choose("Calculator input mode", "Pace");
    await choose("Conversion direction", "Sea Level → Altitude");
    await typeInto("altitude-pace-min-input", "4");
    await typeInto("altitude-pace-sec-input", "30");
    await blurInput("altitude-pace-sec-input");

    expect(
      container.querySelector('[data-testid="primary-result-value"]')
        ?.textContent,
    ).toBe("4:40 /km");
  });

  it("applies classic venue presets, shows extreme altitude caution above 8,500 ft, and applies 0.65x acclimation factor", async () => {
    await renderClient();

    const leadvilleBtn = container.querySelector<HTMLButtonElement>(
      '[data-preset="leadville"]',
    )!;
    await act(async () => leadvilleBtn.click());

    expect(leadvilleBtn.getAttribute("aria-pressed")).toBe("true");
    expect(
      container.querySelector('[data-testid="extreme-altitude-banner"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="vo2-pct-value"]')?.textContent,
    ).toBe("80.0%");
    expect(
      container.querySelector('[data-testid="slowdown-pct-value"]')
        ?.textContent,
    ).toBe("+16.3%");

    // Toggle to Altitude-Acclimated (2+ Weeks) -> 0.65x slowdown (+10.6%)
    await choose("Altitude acclimation status", "Altitude-Acclimated (2+ Weeks)");
    expect(
      container.querySelector('[data-testid="slowdown-pct-value"]')
        ?.textContent,
    ).toBe("+10.6%");

    // Switch back to Flagstaff (6,910 ft) -> banner disappears
    const flagstaffBtn = container.querySelector<HTMLButtonElement>(
      '[data-preset="flagstaff"]',
    )!;
    await act(async () => flagstaffBtn.click());
    expect(
      container.querySelector('[data-testid="extreme-altitude-banner"]'),
    ).toBeNull();
  });

  it("clamps elevation and pace boundaries cleanly across ft/m and min/km / min/mi toggles", async () => {
    await renderClient();

    await typeInto("altitude-elevation-input", "15000");
    await blurInput("altitude-elevation-input");
    expect(container.querySelector("#altitude-elevation-error")).toBeNull();

    await choose("Elevation unit", "m");
    expect(
      container.querySelector<HTMLInputElement>("#altitude-elevation-input")
        ?.value,
    ).toBe("4572");
    expect(container.querySelector("#altitude-elevation-error")).toBeNull();

    await choose("Elevation unit", "ft");
    expect(
      container.querySelector<HTMLInputElement>("#altitude-elevation-input")
        ?.value,
    ).toBe("15000");
    expect(container.querySelector("#altitude-elevation-error")).toBeNull();

    // Pace lower boundary in min/km (2:30/km) -> toggle to min/mi clamps cleanly to 4:02/mi
    await choose("Calculator input mode", "Pace");
    await typeInto("altitude-pace-min-input", "2");
    await typeInto("altitude-pace-sec-input", "30");
    await blurInput("altitude-pace-sec-input");
    expect(container.querySelector("#altitude-pace-error")).toBeNull();

    await choose("Pace unit", "min/mi");
    expect(
      container.querySelector<HTMLInputElement>("#altitude-pace-min-input")
        ?.value,
    ).toBe("4");
    expect(
      container.querySelector<HTMLInputElement>("#altitude-pace-sec-input")
        ?.value,
    ).toBe("02");
    expect(container.querySelector("#altitude-pace-error")).toBeNull();
  });

  it("gates elevation validation errors strictly on blur and syncs aria-invalid with visible error text", async () => {
    await renderClient();

    const elevInput = () =>
      container.querySelector<HTMLInputElement>("#altitude-elevation-input")!;
    const elevError = () => container.querySelector("#altitude-elevation-error");

    await typeInto("altitude-elevation-input", "20000");
    expect(elevError()).toBeNull();
    expect(elevInput().getAttribute("aria-invalid")).toBe("false");
    expect(elevInput().getAttribute("aria-describedby")).toBeNull();

    await blurInput("altitude-elevation-input");
    expect(elevError()?.textContent).toBe(
      en.altitudePaceCalculator.client.errors.elevation,
    );
    expect(elevInput().getAttribute("aria-invalid")).toBe("true");
    expect(elevInput().getAttribute("aria-describedby")).toBe(
      "altitude-elevation-error",
    );

    // Recovering valid elevation clears error immediately
    await typeInto("altitude-elevation-input", "5280");
    expect(elevError()).toBeNull();
    expect(elevInput().getAttribute("aria-invalid")).toBe("false");
  });

  it("hydrates and serializes URL query parameters while preserving window.history.state", async () => {
    await renderClient(
      "?dir=to_sea&mode=race&dist=half&t=6300&eu=m&el=2240&pu=mi&acc=1",
    );

    expect(
      container.querySelector<HTMLInputElement>("#altitude-elevation-input")
        ?.value,
    ).toBe("2240");
    expect(
      container.querySelector<HTMLInputElement>("#altitude-race-hr-input")
        ?.value,
    ).toBe("1");
    expect(
      container.querySelector<HTMLInputElement>("#altitude-race-min-input")
        ?.value,
    ).toBe("45");
    expect(
      container.querySelector('[data-testid="slowdown-pct-value"]')
        ?.textContent,
    ).toBe("+5.1%");

    await typeInto("altitude-elevation-input", "2106");
    expect(window.location.search).toContain("el=2106");
    expect(window.location.search).toContain("acc=1");
    expect(window.history.state).toEqual({ preserved: true });
  });
});
