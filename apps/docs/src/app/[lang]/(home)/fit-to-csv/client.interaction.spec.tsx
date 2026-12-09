// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import {
  Encoder,
  Profile,
  type FileIdMesg,
  type LapMesg,
  type RecordMesg,
  type SessionMesg,
} from "@garmin/fitsdk";
import { FitToCsvClient } from "./client";

function buildCustomFitFile(
  fileName: string,
  options: { includePower?: boolean; includeTemperature?: boolean; includeLaps?: boolean },
) {
  const encoder = new Encoder();
  const startedAt = new Date("2026-11-20T08:00:00.000Z");
  const fileIdMesg: FileIdMesg = {
    manufacturer: "garmin",
    product: 1,
    timeCreated: startedAt,
    type: "activity",
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);
  const recordMesg: RecordMesg = {
    timestamp: startedAt,
    heartRate: 150,
    distance: 0,
    enhancedSpeed: 4.0,
    ...(options.includePower ? { power: 280 } : {}),
    ...(options.includeTemperature ? { temperature: 16 } : {}),
  };
  encoder.onMesg(Profile.MesgNum.RECORD, recordMesg);
  if (options.includeLaps) {
    const lapMesg: LapMesg = {
      startTime: startedAt,
      timestamp: new Date(startedAt.getTime() + 60_000),
      totalElapsedTime: 60,
      totalTimerTime: 60,
      totalDistance: 240,
    };
    encoder.onMesg(Profile.MesgNum.LAP, lapMesg);
  }
  const sessionMesg: SessionMesg = {
    startTime: startedAt,
    timestamp: new Date(startedAt.getTime() + 60_000),
    sport: "running",
    totalElapsedTime: 60,
    totalTimerTime: 60,
    totalDistance: 240,
  };
  encoder.onMesg(Profile.MesgNum.SESSION, sessionMesg);
  const bytes = encoder.close();
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const file = new File([buffer], fileName, {
    type: "application/octet-stream",
  });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => buffer,
  });
  return file;
}

let root: Root;
let container: HTMLDivElement;

describe("FitToCsvClient interactions", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  async function renderClient() {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <FitToCsvClient />
        </NextIntlClientProvider>,
      );
    });
  }

  function findButton(labelText: string) {
    const buttons = Array.from(container.querySelectorAll("button"));
    return buttons.find((btn) =>
      btn.textContent?.trim().includes(labelText),
    );
  }

  async function waitForText(expected: string, timeoutMs = 4_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (container.textContent?.includes(expected)) return;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }
    expect(container.textContent).toContain(expected);
  }

  it("loads the built-in sample FIT file, previews 20 rows, switches datasets & units, and downloads UTF-8 BOM CSV", async () => {
    const createObjectURL = vi.fn(() => "blob:mock-csv");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    await renderClient();

    expect(container.textContent).toContain("Runs locally in your browser");
    const sampleBtn = findButton("Try Sample FIT File");
    expect(sampleBtn).toBeDefined();

    await act(async () => {
      sampleBtn!.click();
    });
    await waitForText("sample-garmin-10k-tempo.fit");

    // Summary stats & 20-row preview table appear
    expect(container.textContent).toContain("Showing first 20 of 30 records");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(20);

    // Post-parse CTA links to verified existing routes
    const viewerLink = container.querySelector('a[href="/fit-file-viewer"]');
    const reviewLink = container.querySelector(
      'a[href="/free-ai-workout-review"]',
    );
    expect(viewerLink).not.toBeNull();
    expect(reviewLink).not.toBeNull();

    // Switch speed unit to m/s and distance unit to Imperial
    const mpsBtn = findButton("m/s");
    const imperialBtn = findButton("Imperial (mi / ft)");
    await act(async () => {
      mpsBtn!.click();
      imperialBtn!.click();
    });
    const headers = Array.from(container.querySelectorAll("thead th")).map(
      (th) => th.textContent?.trim(),
    );
    expect(headers).toContain("speed_m_s");
    expect(headers).toContain("distance_mi");
    expect(headers).toContain("altitude_ft");

    // Keyboard navigate from Records tab to Laps tab
    const recordsTab = container.querySelector<HTMLButtonElement>(
      '[role="tab"][aria-selected="true"]',
    );
    expect(recordsTab).not.toBeNull();
    await act(async () => {
      recordsTab!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    const lapsTab = container.querySelector<HTMLButtonElement>(
      '[role="tab"][aria-selected="true"]',
    );
    expect(lapsTab?.textContent).toContain("Laps CSV");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(3);

    // Download CSV triggers Blob download
    const downloadBtn = findButton("Download Laps CSV");
    expect(downloadBtn?.disabled).toBe(false);
    await act(async () => {
      downloadBtn!.click();
    });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-csv");
  });

  it("shows an accessible alert when an invalid non-FIT file is selected", async () => {
    await renderClient();

    const input = container.querySelector<HTMLInputElement>(
      'input[type="file"]',
    )!;
    const badFile = new File(["plain text not a fit file"], "broken.fit", {
      type: "application/octet-stream",
    });
    // Polyfill File.prototype.arrayBuffer if jsdom omits it
    Object.defineProperty(badFile, "arrayBuffer", {
      value: async () => new TextEncoder().encode("plain text not a fit file").buffer,
    });

    Object.defineProperty(input, "files", {
      value: [badFile],
      configurable: true,
    });

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("Not a valid .FIT binary file");
  });

  it("unions populated columns across a multi-file batch and disables Download Combined when total rows are 0", async () => {
    await renderClient();

    const fileWithoutPower = buildCustomFitFile("file-1.fit", {
      includePower: false,
      includeTemperature: false,
      includeLaps: false,
    });
    const fileWithPower = buildCustomFitFile("file-2.fit", {
      includePower: true,
      includeTemperature: true,
      includeLaps: false,
    });

    const input = container.querySelector<HTMLInputElement>(
      'input[type="file"]',
    )!;
    Object.defineProperty(input, "files", {
      value: [fileWithoutPower, fileWithPower],
      configurable: true,
    });

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await waitForText("Decoded 2 FIT files locally");

    // Columns populated in file #2 (power, temperature) are auto-selected even though file #1 is active and lacks them
    const headers = Array.from(container.querySelectorAll("thead th")).map(
      (th) => th.textContent?.trim(),
    );
    expect(headers).toContain("power");
    expect(headers).toContain("temperature");

    // Records has 2 total rows across the batch -> Download Combined is enabled
    const combinedRecordsBtn = findButton("Download Combined (2 files)");
    expect(combinedRecordsBtn?.disabled).toBe(false);

    // Switch to Laps tab where both files have 0 laps -> both Download buttons must be disabled
    const lapsTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    ).find((tab) => tab.textContent?.includes("Laps CSV"));
    expect(lapsTab).toBeDefined();
    await act(async () => {
      lapsTab!.click();
    });

    const downloadLapsBtn = findButton("Download Laps CSV");
    const combinedLapsBtn = findButton("Download Combined (2 files)");
    expect(downloadLapsBtn?.disabled).toBe(true);
    expect(combinedLapsBtn?.disabled).toBe(true);
  });
});
