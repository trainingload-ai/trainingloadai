// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Encoder,
  Profile,
  type ActivityMesg,
  type FileIdMesg,
  type RecordMesg,
  type SessionMesg,
  type SportMesg,
} from "@garmin/fitsdk";
import enMessages from "../../../../../../../packages/messages/docs/en.json";
import { ConverterRelatedTools } from "@/components/ConverterRelatedTools";
import type { ConverterDirection } from "@/lib/converter-directions";
import { trackToolEvent } from "@/lib/tool-analytics";
import { FitFileRepairClient } from "./client";

vi.mock("@/lib/tool-analytics", () => ({
  trackToolEvent: vi.fn(),
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  vi.mocked(trackToolEvent).mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <NextIntlClientProvider
        locale="en"
        messages={{ fitFileRepair: enMessages.fitFileRepair }}
      >
        <FitFileRepairClient />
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

function makeCleanFitBuffer(recordCount = 12): ArrayBuffer {
  const encoder = new Encoder();
  const startMs = Date.UTC(2026, 4, 15, 7, 0, 0);
  const fileIdMesg: FileIdMesg = {
    type: "activity",
    manufacturer: "garmin",
    product: 3869,
    timeCreated: new Date(startMs),
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);
  const sportMesg: SportMesg = {
    sport: "cycling",
    subSport: "generic",
  };
  encoder.onMesg(Profile.MesgNum.SPORT, sportMesg);
  for (let i = 0; i < recordCount; i += 1) {
    const recMesg: RecordMesg = {
      timestamp: new Date(startMs + i * 5_000),
      distance: i * 40,
      heartRate: 142 + (i % 4),
      power: 230 + i * 2,
    };
    encoder.onMesg(Profile.MesgNum.RECORD, recMesg);
  }
  const endMs = startMs + (recordCount - 1) * 5_000;
  const sessionMesg: SessionMesg = {
    messageIndex: 0,
    event: "session",
    eventType: "stop",
    sport: "cycling",
    startTime: new Date(startMs),
    timestamp: new Date(endMs),
    totalElapsedTime: (recordCount - 1) * 5,
    totalTimerTime: (recordCount - 1) * 5,
    totalDistance: (recordCount - 1) * 40,
  };
  encoder.onMesg(Profile.MesgNum.SESSION, sessionMesg);
  const activityMesg: ActivityMesg = {
    timestamp: new Date(endMs),
    totalTimerTime: (recordCount - 1) * 5,
    numSessions: 1,
    type: "manual",
    event: "activity",
    eventType: "stop",
  };
  encoder.onMesg(Profile.MesgNum.ACTIVITY, activityMesg);
  const bytes = encoder.close();
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  return ab;
}

describe("FitFileRepairClient interaction", () => {
  it("marks a failed user file separately from a failed example", async () => {
    const file = new File(["invalid"], "test.fit");
    Object.defineProperty(file, "arrayBuffer", {
      value: async () => {
        throw new Error("invalid");
      },
    });
    const input = container.querySelector<HTMLInputElement>(
      "#fit-repair-file-input",
    )!;
    Object.defineProperty(input, "files", { value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await import("@/lib/fit-repair");
    });
    expect(trackToolEvent).toHaveBeenCalledWith(
      "tool_failed",
      "activity_file_converter",
      {
        action: "fit_file_repair",
        input_origin: "user",
        error_code: "parse_failed",
      },
    );
  });

  it("loads sample corrupt FIT, displays diagnostics & 99.4% recovery rate, live-updates on option toggles, and replaces cleanly on user upload", async () => {
    expect(container.textContent).toContain("1. Upload Corrupt .FIT File");
    expect(container.textContent).toContain("Ready to Diagnose & Repair");

    await act(async () => {
      buttonByText("Load Sample Corrupt .FIT").click();
      await import("@/lib/fit-repair");
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(container.textContent).toContain(
      "garmin-forerunner-marathon-crash.fit",
    );
    expect(container.textContent).toContain("99.4%");
    expect(container.textContent).toContain("179");
    expect(container.textContent).toContain("Header & File CRC Verified");
    expect(container.textContent).toContain("7 of 7 Issues Repaired");
    expect(container.textContent).toContain("Header CRC Mismatch");
    expect(container.textContent).toContain("File CRC Mismatch");
    expect(container.textContent).toContain("Truncated File Tail");
    expect(container.textContent).toContain("Missing Session Summary");
    expect(container.textContent).toContain("Missing Activity Summary");
    expect(container.textContent).toContain("GPS Teleport Spikes");
    expect(container.textContent).toContain("Extreme HR / Power Spikes");
    expect(container.textContent).toContain("1 heart rate spike(s) > 240 bpm");
    // Repaired max HR must not show 249 bpm when sensor spike stripping is enabled
    const summaryEl = container.querySelector(
      '[data-testid="repaired-summary"]',
    );
    expect(summaryEl?.textContent).not.toContain("/ 249 bpm");

    // Unchecking sensor spike stripping live-updates summary & diagnostic counts
    const sensorCheckbox = container.querySelector<HTMLInputElement>(
      "#opt-strip-sensor-spikes",
    )!;
    await act(async () => {
      sensorCheckbox.click();
    });

    expect(container.textContent).toContain(
      "6 of 7 Issues Repaired (1 skipped)",
    );
    expect(summaryEl?.textContent).toContain("/ 249 bpm");

    // Re-checking restores 7 of 7 repaired
    await act(async () => {
      sensorCheckbox.click();
    });
    expect(container.textContent).toContain("7 of 7 Issues Repaired");

    // Uploading a real user .FIT file cleanly replaces the sample
    const realBuffer = makeCleanFitBuffer(12);
    const userFile = new File([realBuffer], "my-sunday-ride.fit", {
      type: "application/octet-stream",
    });
    Object.defineProperty(userFile, "arrayBuffer", {
      value: async () => realBuffer,
    });

    const fileInput = container.querySelector<HTMLInputElement>(
      "#fit-repair-file-input",
    )!;
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [userFile],
    });

    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(container.textContent).toContain("my-sunday-ride.fit");
    expect(container.textContent).not.toContain(
      "garmin-forerunner-marathon-crash.fit",
    );
    expect(container.querySelector('[data-testid="sample-banner"]')).toBeNull();
    expect(container.textContent).toContain("No Corruption Detected");
    expect(container.textContent).toContain("my-sunday-ride-repaired.fit");
  });

  it("runs repairParsedFit once per load/toggle/upload and renders unclosed header truncation copy when dataSize === 0", async () => {
    const fitRepairMod = await import("@/lib/fit-repair");
    const repairSpy = vi.spyOn(fitRepairMod, "repairParsedFit");

    await act(async () => {
      buttonByText("Load Sample Corrupt .FIT").click();
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    expect(repairSpy).toHaveBeenCalledTimes(1);

    const sensorCheckbox = container.querySelector<HTMLInputElement>(
      "#opt-strip-sensor-spikes",
    )!;
    await act(async () => {
      sensorCheckbox.click();
    });
    expect(repairSpy).toHaveBeenCalledTimes(2);

    // Build an unclosed battery-death FIT file (header dataSize === 0)
    const rawClean = new Uint8Array(makeCleanFitBuffer(10));
    const unclosed = rawClean.slice(0, rawClean.length - 10);
    new DataView(
      unclosed.buffer,
      unclosed.byteOffset,
      unclosed.byteLength,
    ).setUint32(4, 0, true);
    const unclosedBuffer = new ArrayBuffer(unclosed.byteLength);
    new Uint8Array(unclosedBuffer).set(unclosed);

    const deadBatteryFile = new File([unclosedBuffer], "battery-death.fit", {
      type: "application/octet-stream",
    });
    Object.defineProperty(deadBatteryFile, "arrayBuffer", {
      value: async () => unclosedBuffer,
    });

    const fileInput = container.querySelector<HTMLInputElement>(
      "#fit-repair-file-input",
    )!;
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [deadBatteryFile],
    });

    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(repairSpy).toHaveBeenCalledTimes(3);
    expect(container.textContent).toContain("FIT header dataSize was left 0");
    expect(container.textContent).toContain(
      `${unclosedBuffer.byteLength.toLocaleString()} available bytes`,
    );
    expect(container.textContent).not.toContain("of 16 bytes present");

    repairSpy.mockRestore();
  });

  it("triggers binary download with -repaired.fit filename", async () => {
    const createObjectURL = vi.fn(() => "blob:mock-fit");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });

    await act(async () => {
      buttonByText("Load Sample Corrupt .FIT").click();
      await import("@/lib/fit-repair");
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    await act(async () => {
      buttonByText("Download Repaired .FIT").click();
    });

    expect(vi.mocked(trackToolEvent).mock.calls.map(([name]) => name)).toEqual([
      "tool_started",
      "tool_completed",
      "tool_exported",
    ]);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-fit");
    clickSpy.mockRestore();
  });

  it("renders /fit-file-repair reciprocal card in ConverterRelatedTools for EN only and omits it for non-EN", async () => {
    const mockDirection = {
      slug: "tcx-to-fit",
      from: "tcx",
      to: "fit",
      subtitle: "Convert TCX to FIT",
      sourceInfo: { label: "TCX" },
      targetInfo: { label: "FIT" },
      ui: {
        linkLabel: "TCX to FIT",
        otherToolsTitle: "Related Tools",
        relatedOtherTitle: "FIT Tool",
        relatedSameFromTitle: "From TCX",
        relatedSameToTitle: "To FIT",
        relatedHub: "Converter Hub",
        relatedHubTitle: "Hub",
        relatedFitViewer: "FIT File Viewer",
        relatedFitCourse: "FIT Course Converter",
      },
    } as unknown as ConverterDirection;

    const otherDirection = {
      ...mockDirection,
      slug: "gpx-to-fit",
      from: "gpx",
      to: "fit",
      sourceInfo: { label: "GPX" },
      ui: { ...mockDirection.ui, linkLabel: "GPX to FIT" },
    } as unknown as ConverterDirection;

    const messages = {
      tools: { page: enMessages.tools.page },
      fitFileViewer: enMessages.fitFileViewer,
      combineFitFiles: { hub: enMessages.combineFitFiles.hub },
      combineGpxFiles: { hub: enMessages.combineGpxFiles.hub },
      fitFileRepair: { hub: enMessages.fitFileRepair.hub },
      commonLinks: enMessages.commonLinks,
    };

    // EN renders /fit-file-repair
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <ConverterRelatedTools
            directions={[mockDirection, otherDirection]}
            lang="en"
          />
        </NextIntlClientProvider>,
      );
    });
    const enHrefs = Array.from(container.querySelectorAll("a")).map((a) =>
      a.getAttribute("href"),
    );
    expect(enHrefs).toContain("/fit-file-repair");

    // Non-EN (zh) omits /fit-file-repair and never emits /zh/fit-file-repair
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="zh" messages={messages}>
          <ConverterRelatedTools
            directions={[mockDirection, otherDirection]}
            lang="zh"
          />
        </NextIntlClientProvider>,
      );
    });
    const zhHrefs = Array.from(container.querySelectorAll("a")).map((a) =>
      a.getAttribute("href"),
    );
    expect(zhHrefs).not.toContain("/fit-file-repair");
    expect(zhHrefs).not.toContain("/zh/fit-file-repair");
  });
});
