// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { Zone2HeartRateCalculatorClient } from "@/app/[lang]/(home)/zone-2-heart-rate-calculator/client";
import { readZone2Inputs } from "@/app/[lang]/(home)/zone-2-heart-rate-calculator/share-inputs";
import { Zone2QuickCheck } from "./Zone2QuickCheck";

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <Zone2QuickCheck />
      </NextIntlClientProvider>,
    );
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const input = () =>
  container.querySelector<HTMLInputElement>('input[type="number"]')!;
const output = () => container.querySelector("output")!.textContent;
const href = () => container.querySelector("a")!.getAttribute("href");

async function choose(value: string) {
  await act(async () => {
    container
      .querySelector<HTMLInputElement>(`input[value="${value}"]`)!
      .click();
  });
}

async function edit(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("keeps separate sport inputs and only offers FTP for cycling", async () => {
  expect(input().value).toBe("168");
  expect(output()).toBe("136–150 bpm");
  await edit("170");
  expect(output()).toBe("138–152 bpm");
  expect(href()).toBe("/zone-2-heart-rate-calculator?model=lthr&lthr=170");
  await choose("ftp");
  expect(output()).toBe("140–188 W");
  expect(href()).toBe(
    "/power-zones-calculator?model=coggan&baseType=ftp&base=250",
  );
  await choose("running");
  expect(container.querySelector('input[value="ftp"]')).toBeNull();
  expect(output()).toBe("143–150 bpm");
  await choose("maxHr");
  expect(output()).toBe("111–129 bpm");
  await choose("cycling");
  await choose("lthr");
  expect(input().value).toBe("170");
});

describe.each(["cycling", "running"])("%s max HR", (sport) => {
  it.each([
    ["85", "51–59"],
    ["165", "99–115"],
    ["175", "105–122"],
  ])(
    "preserves the range for %s bpm in the linked calculator",
    async (maxHr, range) => {
      await choose(sport);
      await choose("maxHr");
      await edit(maxHr);
      expect(output()).toBe(`${range} bpm`);
      const link = href()!;
      expect(link).toBe(
        `/zone-2-heart-rate-calculator?model=maxHr&maxHr=${maxHr}`,
      );

      const { searchParams } = new URL(link, document.baseURI);
      const initial = readZone2Inputs(Object.fromEntries(searchParams));
      const calculator = document.createElement("div");
      calculator.innerHTML = renderToStaticMarkup(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <Zone2HeartRateCalculatorClient initial={initial} hero={null} />
        </NextIntlClientProvider>,
      );
      expect(
        calculator.querySelector<HTMLInputElement>("#zone2-maxHr")?.value,
      ).toBe(maxHr);
      expect(
        calculator.querySelector('[data-zone="z2"]')?.textContent,
      ).toContain(range);
    },
  );
});

it("removes invalid parameters immediately and reports errors after blur", async () => {
  await edit("");
  expect(href()).toBe("/zone-2-heart-rate-calculator");
  expect(input().getAttribute("aria-invalid")).toBe("false");
  await act(async () => {
    input().focus();
    input().blur();
  });
  expect(input().getAttribute("aria-invalid")).toBe("true");
  expect(input().getAttribute("aria-describedby")).toBe(
    container.querySelector("output")!.id,
  );
  await edit("168");
  expect(input().getAttribute("aria-invalid")).toBe("false");
  expect(output()).toBe("136–150 bpm");
});
