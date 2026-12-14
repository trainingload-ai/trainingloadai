// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { WattsPerKgCalculatorClient } from "./client";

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

async function renderCalculator(search = "") {
  window.history.replaceState(
    { preserved: "router-state" },
    "",
    `/watts-per-kg-calculator${search}`,
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <WattsPerKgCalculatorClient />
        <table data-coggan-table="male">
          <tbody>
            <tr data-coggan-tier="moderate" data-highlight="true">
              <th>Moderate</th>
            </tr>
            <tr data-coggan-tier="good">
              <th>Good</th>
            </tr>
          </tbody>
        </table>
        <table data-coggan-table="female">
          <tbody>
            <tr data-coggan-tier="good">
              <th>Good</th>
            </tr>
          </tbody>
        </table>
        <table data-zwift-table="true">
          <tbody>
            <tr data-zwift-cat="A">
              <th>Cat A</th>
            </tr>
            <tr data-zwift-cat="B" data-highlight="true">
              <th>Cat B</th>
            </tr>
          </tbody>
        </table>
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

async function clickButtonByText(text: string) {
  const button = [...container.querySelectorAll("button")].find(
    (btn) => btn.textContent?.trim() === text,
  );
  if (!button) throw new Error(`Button "${text}" not found`);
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

describe("WattsPerKgCalculatorClient interactions", () => {
  it("renders prefilled default Male 250 W / 70 kg immediately with clean URL and preserves history.state", async () => {
    await renderCalculator();

    expect(
      container.querySelector('[data-testid="wkg-value"]')?.textContent,
    ).toBe("3.57 W/kg");
    expect(
      container.querySelector('[data-testid="coggan-tier-badge"]')?.textContent,
    ).toBe("Moderate (Cat 4)");
    expect(
      container.querySelector('[data-testid="zwift-category-badge"]')
        ?.textContent,
    ).toBe("Zwift Cat B");
    expect(
      container.querySelector('[data-testid="sim-watts-needed"]')?.textContent,
    ).toBe("+23 W");
    expect(
      container.querySelector('[data-testid="sim-weight-loss"]')?.textContent,
    ).toBe("−5.9 kg");
    expect(
      container
        .querySelector('[data-testid="wkg-power-zones-cta"]')
        ?.getAttribute("href"),
    ).toBe("/power-zones-calculator?model=coggan&baseType=ftp&base=250");

    // Untouched default state keeps URL clean
    expect(window.location.search).toBe("");
    expect(window.history.state).toEqual({ preserved: "router-state" });
  });

  it("toggles kg <-> lbs with exact conversion and clamps boundary weights without invalid errors", async () => {
    await renderCalculator();

    // Set minimum kg (35 kg), toggle to lbs -> clamped >= 77.2 lbs and stays valid
    await typeInto("wkg-weight", "35");
    await clickButtonByText("lbs");

    const weightInput = container.querySelector<HTMLInputElement>("#wkg-weight")!;
    expect(Number(weightInput.value)).toBeGreaterThanOrEqual(77.2);
    expect(weightInput.getAttribute("aria-invalid")).toBe("false");
    expect(container.querySelector('[data-testid="wkg-result-panel"]')).not.toBeNull();
    expect(window.history.state).toEqual({ preserved: "router-state" });
  });

  it("updates W/kg, simulator target, healthy floor warning, and SSR table highlights live", async () => {
    await renderCalculator();

    // Raise FTP to 285 W at 70 kg -> 4.07 W/kg -> Good (Cat 3) & Zwift Cat A
    await typeInto("wkg-ftp", "285");

    expect(
      container.querySelector('[data-testid="wkg-value"]')?.textContent,
    ).toBe("4.07 W/kg");
    expect(
      container.querySelector('[data-testid="coggan-tier-badge"]')?.textContent,
    ).toBe("Good (Cat 3)");
    expect(
      container.querySelector('[data-testid="zwift-category-badge"]')
        ?.textContent,
    ).toBe("Zwift Cat A");

    // SSR table highlight moves from moderate/B to good/A
    expect(
      container
        .querySelector('[data-coggan-table="male"] [data-coggan-tier="good"]')
        ?.getAttribute("data-highlight"),
    ).toBe("true");
    expect(
      container
        .querySelector('[data-coggan-table="male"] [data-coggan-tier="moderate"]')
        ?.getAttribute("data-highlight"),
    ).toBeNull();
    expect(
      container
        .querySelector('[data-zwift-table] [data-zwift-cat="A"]')
        ?.getAttribute("data-highlight"),
    ).toBe("true");

    // Pick 5.0 W/kg preset -> large drop / below floor warning triggers
    await clickButtonByText("5.0 W/kg");
    expect(
      container.querySelector('[data-testid="sim-floor-warning"]'),
    ).not.toBeNull();
  });

  it("expands optional 4-Duration Power Profile mode and classifies rider types", async () => {
    await renderCalculator();

    const details = container.querySelector<HTMLDetailsElement>(
      '[data-testid="power-profile-disclosure"]',
    )!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    });

    expect(
      container.querySelector('[data-testid="power-profile-grid"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="rider-type-name"]')?.textContent,
    ).toContain("All-Rounder");

    // Boost 5s peak to 1550 W -> Sprinter
    await typeInto("wkg-p5s", "1550");
    expect(
      container.querySelector('[data-testid="rider-type-name"]')?.textContent,
    ).toContain("Sprinter");
  });

  it("gates aria-invalid and error rendering on blur/commit", async () => {
    await renderCalculator();

    const ftpInput = container.querySelector<HTMLInputElement>("#wkg-ftp")!;
    expect(ftpInput.getAttribute("aria-invalid")).toBe("false");

    // Invalid while typing before blur -> aria-invalid stays false and no error message rendered yet
    await typeInto("wkg-ftp", "10");
    expect(ftpInput.getAttribute("aria-invalid")).toBe("false");
    expect(container.querySelector("#wkg-ftp-error")).toBeNull();

    // On blur -> aria-invalid flips true and #wkg-ftp-error renders
    await blurInput("wkg-ftp");
    expect(ftpInput.getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector("#wkg-ftp-error")?.textContent).toContain(
      "50 and 700 W",
    );
  });

  it("hydrates custom query parameters via layout effect", async () => {
    await renderCalculator("?g=female&ftp=210&w=58&u=kg");

    expect(
      container.querySelector('[data-testid="wkg-value"]')?.textContent,
    ).toBe("3.62 W/kg");
    expect(
      container.querySelector('[data-testid="coggan-tier-badge"]')?.textContent,
    ).toBe("Good (Cat 3)");
    expect(
      container
        .querySelector('[data-coggan-table="female"] [data-coggan-tier="good"]')
        ?.getAttribute("data-highlight"),
    ).toBe("true");
  });
});
