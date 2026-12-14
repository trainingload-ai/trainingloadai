// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { IronmanPlanSchedulerClient } from "./client";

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
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}

async function renderScheduler(search = "") {
  window.history.replaceState(
    { preserved: "router-state" },
    "",
    `/ironman-training-plan${search}`,
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <IronmanPlanSchedulerClient />
        <table data-ironman-tier-table="true">
          <tbody>
            <tr data-ironman-tier="time_crunched">
              <th>Time-Crunched</th>
            </tr>
            <tr data-ironman-tier="finisher" data-highlight="true">
              <th>Finisher</th>
            </tr>
            <tr data-ironman-tier="competitive">
              <th>Competitive</th>
            </tr>
          </tbody>
        </table>
      </NextIntlClientProvider>,
    );
  });
}

async function setDateValue(value: string) {
  const input = container.querySelector<HTMLInputElement>("#ironman-race-date")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function blurDateInput() {
  const input = container.querySelector<HTMLInputElement>("#ironman-race-date")!;
  await act(async () => {
    input.focus();
    input.blur();
  });
}

async function clickButtonContaining(text: string) {
  const button = [...container.querySelectorAll("button")].find((btn) =>
    btn.textContent?.includes(text),
  );
  if (!button) throw new Error(`Button containing "${text}" not found`);
  await act(async () => {
    button.click();
  });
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

describe("IronmanPlanSchedulerClient interactions", () => {
  it("renders prefilled default Finisher 24-week countdown with clean URL and preserves history.state", async () => {
    await renderScheduler();

    expect(
      container.querySelector('[data-testid="ironman-plan-start-date"]')
        ?.textContent,
    ).toBe("Dec 14, 2026");
    expect(
      container.querySelector('[data-testid="ironman-race-day-value"]')
        ?.textContent,
    ).toBe("May 30, 2027");
    expect(
      container.querySelector('[data-testid="ironman-tier-badge"]')?.textContent,
    ).toBe("Finisher (12–16 hrs/wk)");
    expect(
      container.querySelector('[data-testid="ironman-peak-ctl-badge"]')
        ?.textContent,
    ).toBe("Peak CTL 80–95");
    expect(
      container.querySelector('[data-testid="phase-hours-base"]')?.textContent,
    ).toBe("8–11 hrs");
    expect(
      container.querySelector('[data-testid="phase-tss-peak"]')?.textContent,
    ).toBe("750–900 TSS");
    expect(
      container.querySelector('[data-testid="phase-ctl-taper"]')?.textContent,
    ).toBe("TSB +5 to +15");

    // Untouched default state keeps URL param-free and preserves router state
    expect(window.location.search).toBe("");
    expect(window.history.state).toEqual({ preserved: "router-state" });
  });

  it("switches volume tiers live, updates phase load/CTL targets, syncs SSR tier table highlight, and updates URL safely", async () => {
    await renderScheduler();

    await clickButtonContaining("Competitive");

    expect(
      container.querySelector('[data-testid="ironman-tier-badge"]')?.textContent,
    ).toBe("Competitive (16–20 hrs/wk)");
    expect(
      container.querySelector('[data-testid="ironman-peak-ctl-badge"]')
        ?.textContent,
    ).toBe("Peak CTL 95–120");
    expect(
      container.querySelector('[data-testid="phase-hours-peak"]')?.textContent,
    ).toBe("17–20 hrs");
    expect(
      container.querySelector('[data-testid="phase-tss-peak"]')?.textContent,
    ).toBe("950–1,150 TSS");

    expect(
      container
        .querySelector('[data-ironman-tier-table] [data-ironman-tier="competitive"]')
        ?.getAttribute("data-highlight"),
    ).toBe("true");
    expect(
      container
        .querySelector('[data-ironman-tier-table] [data-ironman-tier="finisher"]')
        ?.getAttribute("data-highlight"),
    ).toBeNull();

    expect(window.location.search).toBe("?tier=competitive");
    expect(window.history.state).toEqual({ preserved: "router-state" });

    // Switch to Time-Crunched
    await clickButtonContaining("Time-Crunched");
    expect(
      container.querySelector('[data-testid="ironman-peak-ctl-badge"]')
        ?.textContent,
    ).toBe("Peak CTL 55–70");
    expect(
      container.querySelector('[data-testid="phase-hours-base"]')?.textContent,
    ).toBe("6–8 hrs");
  });

  it("recalculates 24-week start and phase dates when Target Race Date changes and flags compressed windows", async () => {
    await renderScheduler();

    // Pick Oct 10, 2027 (Sunday) -> Week 1 Monday is Apr 26, 2027
    await setDateValue("2027-10-10");
    expect(
      container.querySelector('[data-testid="ironman-plan-start-date"]')
        ?.textContent,
    ).toBe("Apr 26, 2027");
    expect(
      container.querySelector('[data-testid="phase-dates-taper"]')?.textContent,
    ).toBe("Sep 27 – Oct 10, 2027");
    expect(
      container.querySelector('[data-testid="ironman-compressed-notice"]'),
    ).toBeNull();
    expect(window.location.search).toBe("?date=2027-10-10");

    // Pick a date < 24 weeks away (Mar 7, 2027) -> compressed notice appears
    await setDateValue("2027-03-07");
    expect(
      container.querySelector('[data-testid="ironman-compressed-notice"]'),
    ).not.toBeNull();
  });

  it("gates aria-invalid, aria-describedby, and past-date validation errors on blur/commit", async () => {
    await renderScheduler();

    const dateInput =
      container.querySelector<HTMLInputElement>("#ironman-race-date")!;
    expect(dateInput.getAttribute("aria-invalid")).toBe("false");
    expect(dateInput.getAttribute("aria-describedby")).toBe(
      "ironman-race-date-hint",
    );

    // Enter a past date before blur -> no premature error state
    await setDateValue("2025-05-01");
    expect(dateInput.getAttribute("aria-invalid")).toBe("false");
    expect(container.querySelector("#ironman-race-date-error")).toBeNull();

    // Blur commits validation -> aria-invalid flips true and error links via aria-describedby
    await blurDateInput();
    expect(dateInput.getAttribute("aria-invalid")).toBe("true");
    expect(dateInput.getAttribute("aria-describedby")).toBe(
      "ironman-race-date-hint ironman-race-date-error",
    );
    expect(
      container.querySelector("#ironman-race-date-error")?.textContent,
    ).toContain("future race date");
    expect(
      container.querySelector('[data-testid="ironman-invalid-notice"]'),
    ).not.toBeNull();

    // Recovering to a valid future date immediately clears the error
    await setDateValue("2027-07-18");
    expect(dateInput.getAttribute("aria-invalid")).toBe("false");
    expect(container.querySelector("#ironman-race-date-error")).toBeNull();
    expect(
      container.querySelector('[data-testid="ironman-schedule-panel"]'),
    ).not.toBeNull();
  });

  it("hydrates custom query parameters via layout effect", async () => {
    await renderScheduler("?tier=time_crunched&date=2027-10-10");

    expect(
      container.querySelector('[data-testid="ironman-tier-badge"]')?.textContent,
    ).toBe("Time-Crunched (8–12 hrs/wk)");
    expect(
      container.querySelector('[data-testid="ironman-plan-start-date"]')
        ?.textContent,
    ).toBe("Apr 26, 2027");
    expect(
      container
        .querySelector(
          '[data-ironman-tier-table] [data-ironman-tier="time_crunched"]',
        )
        ?.getAttribute("data-highlight"),
    ).toBe("true");
  });
});
