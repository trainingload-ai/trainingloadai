// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../packages/messages/docs/en.json";
import { createSampleSplitGpxFiles } from "@/lib/gpx-combiner";
import { CombineGpxFilesClient } from "./client";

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
        messages={{ combineGpxFiles: enMessages.combineGpxFiles }}
      >
        <CombineGpxFilesClient />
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

function makeGpxFile(name: string, content: string): File {
  const file = new File([content], name, { type: "application/gpx+xml" });
  Object.defineProperty(file, "text", {
    value: async () => content,
  });
  return file;
}

describe("CombineGpxFilesClient interaction", () => {
  it("loads sample 2-part ride, renders SVG route preview + sensor badges, reorders, and updates merge options", async () => {
    expect(container.textContent).toContain("Add 2+ .GPX Files to Combine");

    await act(async () => {
      buttonByText("Load Sample 2-Part Ride").click();
    });

    expect(container.textContent).toContain("morning-climb-part-1.gpx");
    expect(container.textContent).toContain("ridge-descent-part-2.gpx");
    expect(container.textContent).toContain("+3m 00s");
    expect(container.textContent).toContain("1 <trkseg>");
    expect(container.textContent).toContain("HR");
    expect(container.textContent).toContain("Power");
    expect(container.textContent).toContain("Cadence");
    expect(container.textContent).toContain("Elevation");

    // SVG route preview with 2 polylines
    const svg = container.querySelector('svg[role="img"]');
    expect(svg).not.toBeNull();
    expect(svg!.querySelectorAll("polyline")).toHaveLength(2);

    // Post-export conversion CTA links to /gpx-to-fit
    const gpxToFitLink = container.querySelector<HTMLAnchorElement>(
      'a[href="/gpx-to-fit"]',
    );
    expect(gpxToFitLink).not.toBeNull();
    expect(gpxToFitLink!.textContent).toContain("Convert via /gpx-to-fit");

    const downloadBtn = buttonByText("Download Combined .GPX File");
    expect(downloadBtn.disabled).toBe(false);

    // Move part 2 ahead of part 1 -> triggers overlap warning & trims overlapping points
    const moveUpBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Move ridge-descent-part-2.gpx up"]',
    );
    expect(moveUpBtn).not.toBeNull();
    await act(async () => {
      moveUpBtn!.click();
    });
    expect(container.textContent).toContain("Timestamp overlap detected");

    // Sort by Timestamp restores the +3m 00s gap
    await act(async () => {
      buttonByText("Sort by Timestamp").click();
    });
    expect(container.textContent).toContain("+3m 00s");
    expect(container.textContent).not.toContain("Timestamp overlap detected");

    // Switch to separate <trkseg> blocks
    const separateRadio = container.querySelector<HTMLInputElement>(
      "#opt-seg-separate",
    )!;
    await act(async () => {
      separateRadio.click();
    });
    expect(container.textContent).toContain("2 <trkseg> blocks");

    // Unchecking Preserve Extensions switches badges to GPS coordinates only
    const preserveExtCheckbox = container.querySelector<HTMLInputElement>(
      "#opt-preserve-extensions",
    )!;
    await act(async () => {
      preserveExtCheckbox.click();
    });
    expect(container.textContent).toContain("GPS coordinates only");
  });

  it("replaces sample files when user uploads real GPX files, then appends subsequent uploads", async () => {
    await act(async () => {
      buttonByText("Load Sample 2-Part Ride").click();
    });

    expect(container.textContent).toContain("morning-climb-part-1.gpx");
    expect(container.textContent).toContain("ridge-descent-part-2.gpx");

    const [sampleA, sampleB] = createSampleSplitGpxFiles();
    const userFile1 = makeGpxFile("my-trail-stage-1.gpx", sampleA.content);
    const userFile2 = makeGpxFile("my-trail-stage-2.gpx", sampleB.content);

    const fileInput = container.querySelector<HTMLInputElement>(
      "#combine-gpx-file-input",
    )!;
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [userFile1, userFile2],
    });

    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    // Real user files replace the sample queue completely
    expect(container.textContent).toContain("my-trail-stage-1.gpx");
    expect(container.textContent).toContain("my-trail-stage-2.gpx");
    expect(container.textContent).not.toContain("morning-climb-part-1.gpx");
    expect(container.textContent).not.toContain("ridge-descent-part-2.gpx");
    expect(container.textContent).toContain("2 files queued");

    // Subsequent real user upload appends normally
    const userFile3 = makeGpxFile("my-trail-stage-3.gpx", sampleB.content);
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [userFile3],
    });
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(container.textContent).toContain("my-trail-stage-3.gpx");
    expect(container.textContent).toContain("3 files queued");
  });

  it("handles timeless routes and surfaces an accessible alert for malformed XML", async () => {
    const timelessA = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Day 1</name><trkseg>
    <trkpt lat="46.0" lon="7.0"><ele>800</ele></trkpt>
    <trkpt lat="46.01" lon="7.01"><ele>920</ele></trkpt>
  </trkseg></trk>
</gpx>`;
    const timelessB = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Day 2</name><trkseg>
    <trkpt lat="46.01" lon="7.01"><ele>920</ele></trkpt>
    <trkpt lat="46.02" lon="7.02"><ele>1050</ele></trkpt>
  </trkseg></trk>
</gpx>`;

    const fileInput = container.querySelector<HTMLInputElement>(
      "#combine-gpx-file-input",
    )!;
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [
        makeGpxFile("day-1-route.gpx", timelessA),
        makeGpxFile("day-2-route.gpx", timelessB),
      ],
    });

    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(container.textContent).toContain("Route (no timestamps)");
    expect(container.textContent).toContain("Timeless route");
    expect(buttonByText("Download Combined .GPX File").disabled).toBe(false);

    // Upload a malformed file -> shows role="alert"
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [makeGpxFile("broken.gpx", "<gpx><trk><broken>")],
    });
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain("broken.gpx");
  });
});
