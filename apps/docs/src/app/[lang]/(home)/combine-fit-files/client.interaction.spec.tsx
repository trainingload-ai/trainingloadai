// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../packages/messages/docs/en.json";
import { CombineFitFilesClient } from "./client";

vi.mock("@/lib/tool-analytics", () => ({
  trackToolEvent: vi.fn(),
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <NextIntlClientProvider
        locale="en"
        messages={{ combineFitFiles: enMessages.combineFitFiles }}
      >
        <CombineFitFilesClient />
      </NextIntlClientProvider>,
    );
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function buttonByText(text: string): HTMLButtonElement {
  const match = Array.from(
    container.querySelectorAll<HTMLButtonElement>("button"),
  ).find((btn) => btn.textContent?.includes(text));
  if (!match) throw new Error(`Button containing "${text}" not found`);
  return match;
}

describe("CombineFitFilesClient interaction", () => {
  it("loads sample split FIT files, detects the gap, verifies CRCs, reorders, and updates merge options", async () => {
    expect(container.textContent).toContain("Add 2+ .FIT Files to Combine");

    await act(async () => {
      buttonByText("Try Sample Split FIT Files").click();
      await import("@/lib/fit-combiner");
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(container.textContent).toContain("garmin-part-1-warmup-climb.fit");
    expect(container.textContent).toContain(
      "garmin-part-2-after-battery-restart.fit",
    );
    expect(container.textContent).toContain("+3m 00s");
    expect(container.textContent).toContain("Header & File CRC OK");
    expect(container.textContent).toContain("55m 00s / 58m 00s");

    const downloadBtn = buttonByText("Download Combined .FIT File");
    expect(downloadBtn.disabled).toBe(false);

    // Manually move part 2 ahead of part 1 -> triggers overlap warning
    const moveUpBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Move garmin-part-2-after-battery-restart.fit up"]',
    );
    expect(moveUpBtn).not.toBeNull();
    await act(async () => {
      moveUpBtn!.click();
    });

    expect(container.textContent).toContain("Timestamp overlap detected");

    // Sort chronologically restores the original +3m 00s gap
    await act(async () => {
      buttonByText("Sort Chronologically").click();
    });
    expect(container.textContent).toContain("+3m 00s");
    expect(container.textContent).not.toContain("Timestamp overlap detected");

    // Unchecking "Keep original timestamps" stitches sequentially (55m 01s elapsed)
    const keepTsCheckbox = container.querySelector<HTMLInputElement>(
      "#opt-keep-timestamps",
    )!;
    await act(async () => {
      keepTsCheckbox.click();
    });
    expect(container.textContent).toContain("55m 00s / 55m 01s");
    expect(container.textContent).toContain("Header & File CRC OK");

    // Switching to file-boundary laps keeps 2 laps and valid CRC
    const boundaryLapRadio = container.querySelector<HTMLInputElement>(
      "#opt-laps-boundaries",
    )!;
    await act(async () => {
      boundaryLapRadio.click();
    });
    expect(container.textContent).toContain("2 laps");
    expect(container.textContent).toContain("Header & File CRC OK");
  });

  it("replaces sample split files instead of appending when the user uploads real FIT files", async () => {
    await act(async () => {
      buttonByText("Try Sample Split FIT Files").click();
      await import("@/lib/fit-combiner");
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(container.textContent).toContain("garmin-part-1-warmup-climb.fit");
    expect(container.textContent).toContain(
      "garmin-part-2-after-battery-restart.fit",
    );

    const { createSampleSplitFitFiles } = await import("@/lib/fit-combiner");
    const [rawA, rawB] = createSampleSplitFitFiles();
    const makeFile = (name: string, buffer: ArrayBuffer) => {
      const file = new File([buffer], name, {
        type: "application/octet-stream",
      });
      Object.defineProperty(file, "arrayBuffer", {
        value: async () => buffer,
      });
      return file;
    };

    const userFile1 = makeFile("my-real-run-part-1.fit", rawA.buffer);
    const userFile2 = makeFile("my-real-run-part-2.fit", rawB.buffer);

    const fileInput = container.querySelector<HTMLInputElement>(
      "#combine-fit-file-input",
    )!;
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [userFile1, userFile2],
    });

    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    // Real user files replace the sample queue completely (zero fake sample files remain)
    expect(container.textContent).toContain("my-real-run-part-1.fit");
    expect(container.textContent).toContain("my-real-run-part-2.fit");
    expect(container.textContent).not.toContain(
      "garmin-part-1-warmup-climb.fit",
    );
    expect(container.textContent).not.toContain(
      "garmin-part-2-after-battery-restart.fit",
    );
    expect(container.textContent).toContain("2 files queued");

    // Subsequent real user uploads append normally once inputOrigin is "user"
    const userFile3 = makeFile("my-real-run-part-3.fit", rawB.buffer);
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [userFile3],
    });
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    expect(container.textContent).toContain("my-real-run-part-3.fit");
    expect(container.textContent).toContain("3 files queued");
  });
});
