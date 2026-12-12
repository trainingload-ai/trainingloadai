// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../packages/messages/docs/en.json";
import {
  buildConverterDirections,
  type ConverterDirectionCopy,
} from "@/lib/converter-directions";
import { ConverterRelatedTools } from "./ConverterRelatedTools";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const directions = buildConverterDirections(
  enMessages.converterDirections.copy as ConverterDirectionCopy,
);

function renderForLocale(lang: string) {
  return act(async () => {
    root.render(
      <NextIntlClientProvider
        locale={lang}
        messages={{
          tools: enMessages.tools,
          fitFileViewer: enMessages.fitFileViewer,
          combineFitFiles: { hub: enMessages.combineFitFiles.hub },
          combineGpxFiles: { hub: enMessages.combineGpxFiles.hub },
          fitFileRepair: { hub: enMessages.fitFileRepair.hub },
          commonLinks: enMessages.commonLinks,
        }}
      >
        <ConverterRelatedTools
          directions={directions}
          lang={lang}
        />
      </NextIntlClientProvider>,
    );
  });
}

describe("ConverterRelatedTools non-EN reciprocal link guard", () => {
  it("renders /combine-gpx-files and /combine-fit-files on English pages", async () => {
    await renderForLocale("en");
    const hrefs = Array.from(container.querySelectorAll("a")).map((a) =>
      a.getAttribute("href"),
    );

    expect(hrefs).toContain("/combine-gpx-files");
    expect(hrefs).toContain("/combine-fit-files");
    expect(hrefs).toContain("/fit-to-csv");
  });

  it("never emits /combine-gpx-files or localized 404 variants on non-EN pages", async () => {
    for (const locale of ["zh", "ja", "de"]) {
      await renderForLocale(locale);
      const hrefs = Array.from(container.querySelectorAll("a")).map(
        (a) => a.getAttribute("href") ?? "",
      );

      expect(hrefs.some((href) => href.includes("combine-gpx-files"))).toBe(
        false,
      );
      expect(hrefs.some((href) => href.includes("combine-fit-files"))).toBe(
        false,
      );
      expect(hrefs.some((href) => href.includes("fit-to-csv"))).toBe(false);
    }
  });
});
