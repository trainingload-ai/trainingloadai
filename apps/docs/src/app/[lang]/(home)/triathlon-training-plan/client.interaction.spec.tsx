// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { TriathlonPlanMatcherClient } from "./client";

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
    `/triathlon-training-plan${search}`,
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <TriathlonPlanMatcherClient />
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

async function clickDistance(id: string) {
  const button = container.querySelector<HTMLButtonElement>(
    `[data-distance="${id}"]`,
  )!;
  await act(async () => button.click());
}

async function chooseLimiter(label: string) {
  const group = container.querySelector(
    `[aria-label="${en.triathlonTrainingPlan.client.fields.limiterAria}"]`,
  )!;
  const button = Array.from(
    group.querySelectorAll<HTMLButtonElement>("button"),
  ).find((btn) => btn.textContent === label)!;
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

describe("TriathlonPlanMatcherClient interactions", () => {
  it("prefills Olympic / 7 hrs/wk / Balanced with computed outputs and keeps default URL clean", async () => {
    await renderClient();

    expect(window.location.search).toBe("");
    expect(window.history.state).toEqual({ preserved: true });

    expect(
      container.querySelector('[data-testid="readiness-badge"]')?.textContent,
    ).toContain("On Target");
    expect(
      container.querySelector('[data-testid="stretch-warning-banner"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="plan-duration-value"]')
        ?.textContent,
    ).toBe("12–16 weeks");
    expect(
      container.querySelector('[data-testid="weekly-tss-value"]')?.textContent,
    ).toBe("350–460");
    expect(
      container.querySelector('[data-testid="peak-ctl-value"]')?.textContent,
    ).toBe("58 CTL");
    expect(
      container.querySelector('[data-testid="split-swim"]')?.textContent,
    ).toContain("1.4 hrs");
    expect(
      container.querySelector('[data-testid="split-bike"]')?.textContent,
    ).toContain("3.4 hrs");
    expect(
      container.querySelector('[data-testid="split-run"]')?.textContent,
    ).toContain("2.2 hrs");
    expect(
      container
        .querySelector('[data-testid="matcher-primary-cta"]')
        ?.getAttribute("href"),
    ).toBe("/olympic-triathlon-training-plan");
  });

  it("shows stretch warning for 140.6 below 10 hrs/wk and clears when hours increase to 12 hrs/wk", async () => {
    await renderClient();

    await clickDistance("full_140_6");
    expect(
      container.querySelector('[data-testid="readiness-badge"]')?.textContent,
    ).toContain("Stretch — Consider Stepping Down or Extending Timeline");
    expect(
      container.querySelector('[data-testid="stretch-warning-banner"]'),
    ).not.toBeNull();
    expect(
      container
        .querySelector('[data-testid="matcher-primary-cta"]')
        ?.getAttribute("href"),
    ).toBe("/ironman-training-plan");

    await typeInto("triathlon-hours-input", "12");
    expect(
      container.querySelector('[data-testid="readiness-badge"]')?.textContent,
    ).toContain("On Target");
    expect(
      container.querySelector('[data-testid="stretch-warning-banner"]'),
    ).toBeNull();
    expect(window.location.search).toContain("dist=full_140_6");
    expect(window.location.search).toContain("hrs=12");
    expect(window.history.state).toEqual({ preserved: true });
  });

  it("rebalances discipline hours when changing limiter", async () => {
    await renderClient();

    await chooseLimiter("New to Swimming");
    expect(
      container.querySelector('[data-testid="split-swim"]')?.textContent,
    ).toContain("1.8 hrs");
    expect(window.location.search).toContain("lim=swim");

    await chooseLimiter("Need Run Durability");
    expect(
      container.querySelector('[data-testid="split-run"]')?.textContent,
    ).toContain("2.7 hrs");
  });

  it("gates weekly hours validation strictly on blur and syncs aria-invalid and aria-describedby", async () => {
    await renderClient();

    const hoursInput = () =>
      container.querySelector<HTMLInputElement>("#triathlon-hours-input")!;
    const hoursError = () => container.querySelector("#triathlon-hours-error");

    await typeInto("triathlon-hours-input", "25");
    expect(hoursError()).toBeNull();
    expect(hoursInput().getAttribute("aria-invalid")).toBe("false");
    expect(hoursInput().getAttribute("aria-describedby")).toBe(
      "triathlon-hours-hint",
    );

    await blurInput("triathlon-hours-input");
    expect(hoursError()?.textContent).toBe(
      en.triathlonTrainingPlan.client.errors.weeklyHours,
    );
    expect(hoursInput().getAttribute("aria-invalid")).toBe("true");
    expect(hoursInput().getAttribute("aria-describedby")).toBe(
      "triathlon-hours-hint triathlon-hours-error",
    );

    await typeInto("triathlon-hours-input", "8");
    expect(hoursError()).toBeNull();
    expect(hoursInput().getAttribute("aria-invalid")).toBe("false");
    expect(hoursInput().getAttribute("aria-describedby")).toBe(
      "triathlon-hours-hint",
    );
  });

  it("hydrates URL query parameters on mount without clobbering window.history.state", async () => {
    await renderClient("?dist=half_70_3&hrs=10&lim=bike");

    expect(
      container.querySelector<HTMLInputElement>("#triathlon-hours-input")
        ?.value,
    ).toBe("10");
    expect(
      container.querySelector('[data-testid="plan-duration-value"]')
        ?.textContent,
    ).toBe("16–20 weeks");
    expect(
      container.querySelector('[data-testid="split-bike"]')?.textContent,
    ).toContain("5.5 hrs");
    expect(
      container
        .querySelector('[data-testid="matcher-primary-cta"]')
        ?.getAttribute("href"),
    ).toBe("/ironman-70-3-training-plan");
    expect(window.history.state).toEqual({ preserved: true });
  });
});
