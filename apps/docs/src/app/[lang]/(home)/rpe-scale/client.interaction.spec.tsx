// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import { RpeScaleClient } from "./client";
import {
  RPE_SCALE_UPDATED_EVENT,
  RpeTableHighlight,
  type RpeScaleUpdatedDetail,
} from "./highlight";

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

async function renderClient({
  locale = "en",
  messages = en,
  search = "",
  withTable = false,
}: {
  locale?: string;
  messages?: Record<string, unknown>;
  search?: string;
  withTable?: boolean;
} = {}) {
  window.history.replaceState(
    { preserved: true },
    "",
    `${locale === "en" ? "" : `/${locale}`}/rpe-scale${search}`,
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider
        locale={locale}
        messages={messages}
        timeZone="UTC"
      >
        <RpeScaleClient />
        {withTable ? (
          <>
            <table>
              <tbody>
                <tr data-rpe-band="band_1" data-active="false">
                  <th>1</th>
                </tr>
                <tr data-rpe-band="band_2_3" data-active="false">
                  <th>2–3</th>
                </tr>
                <tr data-rpe-band="band_6_7" data-active="true">
                  <th>6–7</th>
                </tr>
                <tr data-rpe-band="band_8_9" data-active="false">
                  <th>8–9</th>
                </tr>
                <tr data-rpe-band="band_10" data-active="false">
                  <th>10</th>
                </tr>
              </tbody>
            </table>
            <RpeTableHighlight />
          </>
        ) : null}
      </NextIntlClientProvider>,
    );
  });
}

async function setInputValue(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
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

describe("RpeScaleClient interactions", () => {
  it("prefills RPE 6 / 45 min with 270 AU Moderate load, Borg 15, HR zone, talk test, and clean default URL", async () => {
    await renderClient();

    expect(
      container.querySelector('[data-testid="srpe-load-value"]')?.textContent,
    ).toBe("270 AU");
    expect(
      container.querySelector('[data-testid="srpe-tier-badge"]')?.textContent,
    ).toBe("Moderate");
    expect(
      container.querySelector('[data-testid="rpe-borg-value"]')?.textContent,
    ).toBe("15");
    expect(
      container.querySelector('[data-testid="rpe-hrzone-value"]')?.textContent,
    ).toBe("Zone 3–4 · 80–88% Max HR");
    expect(
      container.querySelector('[data-testid="rpe-talktest-value"]')?.textContent,
    ).toBe("Short phrases only");
    expect(
      container.querySelector('[data-testid="rpe-session-value"]')?.textContent,
    ).toBe("Tempo / Threshold");

    // Untouched default state keeps URL query string empty and preserves history.state
    expect(window.location.search).toBe("");
    expect(window.history.state).toEqual({ preserved: true });
  });

  it("updates sRPE, tier badge, Borg map, URL query, and highlights the active table band on pill tap and slider change", async () => {
    const events: RpeScaleUpdatedDetail[] = [];
    const listener = (event: Event) => {
      events.push((event as CustomEvent<RpeScaleUpdatedDetail>).detail);
    };
    window.addEventListener(RPE_SCALE_UPDATED_EVENT, listener);

    await renderClient({ withTable: true });

    // Tap RPE 10 pill -> 10 * 45 = 450 AU (Hard)
    const pillGroup = container.querySelector(
      '[role="group"][aria-label="Quick select RPE 1 to 10"]',
    )!;
    const pill10 = Array.from(
      pillGroup.querySelectorAll<HTMLButtonElement>("button"),
    ).find((button) => button.textContent === "10")!;
    await act(async () => pill10.click());

    expect(
      container.querySelector('[data-testid="srpe-load-value"]')?.textContent,
    ).toBe("450 AU");
    expect(
      container.querySelector('[data-testid="srpe-tier-badge"]')?.textContent,
    ).toBe("Hard");
    expect(
      container.querySelector('[data-testid="rpe-borg-value"]')?.textContent,
    ).toBe("19–20");
    expect(window.location.search).toBe("?rpe=10&duration=45");
    expect(window.history.state).toEqual({ preserved: true });
    expect(
      container.querySelector('[data-rpe-band="band_10"]')?.getAttribute(
        "data-active",
      ),
    ).toBe("true");
    expect(
      container.querySelector('[data-rpe-band="band_6_7"]')?.getAttribute(
        "data-active",
      ),
    ).toBe("false");

    // Change slider to RPE 2 -> 2 * 45 = 90 AU (Recovery)
    const slider = container.querySelector<HTMLInputElement>(
      'input[type="range"]',
    )!;
    await setInputValue(slider, "2");

    expect(
      container.querySelector('[data-testid="srpe-load-value"]')?.textContent,
    ).toBe("90 AU");
    expect(
      container.querySelector('[data-testid="srpe-tier-badge"]')?.textContent,
    ).toBe("Recovery");
    expect(
      container.querySelector('[data-testid="rpe-borg-value"]')?.textContent,
    ).toBe("9");
    expect(
      container.querySelector('[data-rpe-band="band_2_3"]')?.getAttribute(
        "data-active",
      ),
    ).toBe("true");
    expect(events.at(-1)).toEqual({ rpe: 2, bandId: "band_2_3" });

    window.removeEventListener(RPE_SCALE_UPDATED_EVENT, listener);
  });

  it("gates duration validation errors until blur and manages aria-invalid and aria-describedby", async () => {
    await renderClient();

    const durationInput = container.querySelector<HTMLInputElement>(
      'input[type="number"]',
    )!;
    expect(durationInput.getAttribute("aria-invalid")).toBe("false");

    // Type invalid duration 0 without blurring -> no premature ARIA error
    await setInputValue(durationInput, "0");
    expect(durationInput.getAttribute("aria-invalid")).toBe("false");
    expect(container.querySelector('[role="alert"]')).toBeNull();

    // Blur -> displays validation error and links aria-describedby
    await act(async () => {
      durationInput.focus();
      durationInput.blur();
    });
    expect(durationInput.getAttribute("aria-invalid")).toBe("true");
    const describedBy = durationInput.getAttribute("aria-describedby") ?? "";
    expect(describedBy.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(container.textContent).toContain(
      "Enter a duration between 1 and 600 minutes.",
    );

    // Fix to 90 min -> 6 * 90 = 540 AU (Very High) and clears aria-invalid
    await setInputValue(durationInput, "90");
    expect(durationInput.getAttribute("aria-invalid")).toBe("false");
    expect(
      container.querySelector('[data-testid="srpe-load-value"]')?.textContent,
    ).toBe("540 AU");
    expect(
      container.querySelector('[data-testid="srpe-tier-badge"]')?.textContent,
    ).toBe("Very High");
  });

  it("restores shared URL query parameters and renders cleanly in Japanese locale", async () => {
    await renderClient({
      locale: "ja",
      messages: ja,
      search: "?rpe=8&duration=50",
    });

    expect(
      container.querySelector('[data-testid="srpe-load-value"]')?.textContent,
    ).toBe("400 AU");
    expect(
      container.querySelector('[data-testid="srpe-tier-badge"]')?.textContent,
    ).toBe(ja.rpeScale.calculator.tiers.hard);
    expect(
      container.querySelector('[data-testid="rpe-borg-value"]')?.textContent,
    ).toBe("17");
    expect(container.textContent).not.toContain("rpeScale.calculator");
  });
});
