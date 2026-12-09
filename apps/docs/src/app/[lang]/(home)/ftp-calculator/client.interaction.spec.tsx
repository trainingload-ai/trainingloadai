// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { FtpCalculatorClient } from "./client";
import { FtpTableHighlight } from "./highlight";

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

async function renderCalculator(search: string) {
  window.history.replaceState(null, "", `/ftp-calculator${search}`);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <FtpCalculatorClient hero={<h1>FTP Calculator</h1>} />
        <section id="levels">
          <table>
            <tbody>
              <tr data-band="recreational" />
              <tr data-band="club" />
              <tr data-band="strong_club" />
              <tr data-band="competitive" />
            </tbody>
          </table>
        </section>
        <FtpTableHighlight />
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

describe("FTP calculator eFTP interactions", () => {
  it("preserves the eFTP W/kg highlight when toggling Metric / Imperial units", async () => {
    // 275 W for 12 min -> 254 W eFTP; 254 / 70 = 3.63 W/kg -> strong_club
    await renderCalculator("?tab=eftp&eftpMin=12&eftpPower=275&weight=70");

    const strongClubRow = () =>
      container.querySelector('[data-band="strong_club"]')!;
    expect(strongClubRow().classList.contains("isMatch")).toBe(true);

    const imperialButton = container.querySelector<HTMLButtonElement>(
      "#ftp-units-imperial",
    )!;
    const metricButton = container.querySelector<HTMLButtonElement>(
      "#ftp-units-metric",
    )!;

    await act(async () => imperialButton.click());
    expect(strongClubRow().classList.contains("isMatch")).toBe(true);
    expect(window.location.search).toContain("tab=eftp");
    expect(window.location.search).toContain("units=imperial");
    expect(window.location.search).toContain("eftpPower=275");

    await act(async () => metricButton.click());
    expect(strongClubRow().classList.contains("isMatch")).toBe(true);
    expect(window.location.search).toBe(
      "?tab=eftp&eftpMin=12&eftpPower=275&weight=70",
    );
  });

  it("hydrates and serializes 2-point CP state in the URL query", async () => {
    // (280*15 - 380*3) / (15 - 3) = (4200 - 1140) / 12 = 255 W -> 3.64 W/kg -> strong_club
    await renderCalculator(
      "?tab=eftp&eftpMode=cp&cpT1=3&cpP1=380&cpT2=15&cpP2=280&weight=70",
    );

    expect(
      container.querySelector<HTMLInputElement>("#eftp-short-power")?.value,
    ).toBe("380");
    expect(
      container.querySelector<HTMLInputElement>("#eftp-long-duration")?.value,
    ).toBe("15");
    expect(container.querySelector("#result")?.textContent).toContain("255");
    expect(
      container
        .querySelector('[data-band="strong_club"]')!
        .classList.contains("isMatch"),
    ).toBe(true);

    await typeInto("eftp-short-power", "360");
    expect(window.location.search).toBe(
      "?tab=eftp&eftpMode=cp&cpT1=3&cpP1=360&cpT2=15&cpP2=280&weight=70",
    );
  });

  it("gates 2-point CP validation on blur and keeps aria-invalid synced with #eftp-cp-error", async () => {
    await renderCalculator("?tab=eftp&eftpMode=cp");

    const shortPower = () =>
      container.querySelector<HTMLInputElement>("#eftp-short-power")!;
    const longPower = () =>
      container.querySelector<HTMLInputElement>("#eftp-long-power")!;
    const cpError = () => container.querySelector("#eftp-cp-error");

    // Typing "4" on the way to "400" must not flash power_order or mark invalid
    await typeInto("eftp-short-power", "4");
    expect(cpError()).toBeNull();
    expect(shortPower().getAttribute("aria-invalid")).toBe("false");
    expect(shortPower().getAttribute("aria-describedby")).toBeNull();
    expect(longPower().getAttribute("aria-invalid")).toBe("false");

    // Typing "0" before blur must not expose aria-invalid="true" without an error element
    await typeInto("eftp-short-power", "0");
    expect(cpError()).toBeNull();
    expect(shortPower().getAttribute("aria-invalid")).toBe("false");
    expect(shortPower().getAttribute("aria-describedby")).toBeNull();

    // After blur, out-of-range power uses the unified eftp.errors.invalid_power message
    await blurInput("eftp-short-power");
    expect(cpError()?.textContent).toBe(
      en.estimateCp.page.eftp.errors.invalid_power,
    );
    expect(shortPower().getAttribute("aria-invalid")).toBe("true");
    expect(shortPower().getAttribute("aria-describedby")).toBe("eftp-cp-error");
    expect(longPower().getAttribute("aria-invalid")).toBe("false");
    expect(longPower().getAttribute("aria-describedby")).toBeNull();

    // Committing shortPower < longPower triggers power_order on both power inputs
    await typeInto("eftp-short-power", "200");
    expect(cpError()).toBeNull();
    await blurInput("eftp-short-power");
    expect(cpError()?.textContent).toBe(
      en.estimateCp.page.eftp.errors.power_order,
    );
    expect(shortPower().getAttribute("aria-invalid")).toBe("true");
    expect(shortPower().getAttribute("aria-describedby")).toBe("eftp-cp-error");
    expect(longPower().getAttribute("aria-invalid")).toBe("true");
    expect(longPower().getAttribute("aria-describedby")).toBe("eftp-cp-error");

    // Starting to re-type clears premature error until blur
    await typeInto("eftp-short-power", "3");
    expect(cpError()).toBeNull();
    expect(shortPower().getAttribute("aria-invalid")).toBe("false");
    expect(longPower().getAttribute("aria-invalid")).toBe("false");

    await typeInto("eftp-short-power", "380");
    await blurInput("eftp-short-power");
    expect(cpError()).toBeNull();
    expect(container.querySelector("#result")?.textContent).toContain("240");
  });
});
