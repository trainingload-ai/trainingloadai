// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zh from "@trainingloadai/messages/docs/zh.json";

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  postHogEnabled: true,
  shouldThrow: false,
}));

vi.mock("next/image", () => ({
  default: ({ alt, src }: { alt: string; src: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={src} />
  ),
}));

vi.mock("@/lib/posthog-client", () => ({
  isPostHogEnabled: () => mocks.postHogEnabled,
  capturePostHogEvent: (name: string, props: Record<string, unknown>) => {
    if (mocks.shouldThrow) throw new Error("PostHog failed");
    mocks.capture(name, props);
  },
}));

import { CalculatorPromo } from "@/components/calculators/app-promo";
import {
  __resetFirstViewerDownloadForTest,
  firstViewerDownload,
  FitDownloadFeedback,
} from "./components/fit-download-feedback";
import {
  buildFitViewerAppUrl,
  createIntentDeduper,
} from "@/lib/fit-viewer-telemetry";

let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.capture.mockReset();
  mocks.postHogEnabled = true;
  mocks.shouldThrow = false;
  __resetFirstViewerDownloadForTest();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  __resetFirstViewerDownloadForTest();
});

describe("fit-viewer analytics UI integration", () => {
  it("tracks first-download dialog exposure once, close reasons, and attributed /calendar CTA", () => {
    const onDismiss = vi.fn();
    const deduper = createIntentDeduper();
    const claimOnce = (key: string) => deduper.claim(key);

    act(() => {
      root.render(
        <FitDownloadFeedback
          message="JSON download started"
          lang="zh"
          copy={zh.fitFileViewer.page.viewer}
          onDismiss={onDismiss}
          invoker={null}
          format="json"
          entrySource="inspect_file"
          dialogId={1}
          claimOnce={claimOnce}
        />,
      );
    });

    const shownCalls = mocks.capture.mock.calls.filter(
      ([name]) => name === "fit_viewer_first_download_prompt_shown",
    );
    expect(shownCalls).toHaveLength(1);
    expect(shownCalls[0]?.[1]).toMatchObject({
      app: "docs",
      tool_id: "fit_file_viewer",
      event_schema_version: "1.0",
      lang: "zh",
      locale: "zh",
      cta_placement: "post_conversion_prompt",
      cta_source: "first_download_dialog",
      export_format: "json",
      entry_source: "inspect_file",
    });

    const cta = document.body.querySelector<HTMLAnchorElement>(
      'a[href^="https://app.trainingload.ai/"]',
    )!;
    expect(cta).toBeTruthy();
    expect(cta.target).toBe("_blank");
    expect(cta.rel).toBe("noopener noreferrer");
    expect(cta.href).toBe(
      buildFitViewerAppUrl({ lang: "zh", ctaSource: "first_download_dialog" }),
    );

    act(() => {
      cta.click();
    });

    expect(
      mocks.capture.mock.calls.find(([name]) => name === "tool_app_cta_clicked")?.[1],
    ).toMatchObject({
      tool_id: "fit_file_viewer",
      cta_placement: "post_conversion_prompt",
      action: "first_download_dialog",
      cta_source: "first_download_dialog",
      destination: "app_home",
      export_format: "json",
      entry_source: "inspect_file",
      lang: "zh",
    });
    expect(
      mocks.capture.mock.calls.find(
        ([name]) => name === "fit_viewer_first_download_prompt_dismissed",
      )?.[1],
    ).toMatchObject({
      tool_id: "fit_file_viewer",
      cta_placement: "post_conversion_prompt",
      cta_source: "first_download_dialog",
      reason: "cta_click",
      dismiss_reason: "cta_click",
      export_format: "json",
    });
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("reports close_button and escape dismiss reasons accurately and survives SDK failures", () => {
    const onDismiss = vi.fn();
    mocks.shouldThrow = true;

    act(() => {
      root.render(
        <FitDownloadFeedback
          message="CSV download started"
          lang="zh"
          copy={zh.fitFileViewer.page.viewer}
          onDismiss={onDismiss}
          invoker={null}
          format="csv"
          entrySource="try_sample_fit"
          dialogId={2}
        />,
      );
    });

    const closeBtn = document.body.querySelector<HTMLButtonElement>(
      `button[aria-label="${zh.fitFileViewer.page.viewer.close}"]`,
    )!;
    expect(() => {
      act(() => {
        closeBtn.click();
      });
    }).not.toThrow();
    expect(onDismiss).toHaveBeenCalledOnce();

    // Now re-render with tracking enabled and test close_button reason payload.
    mocks.shouldThrow = false;
    onDismiss.mockReset();
    act(() => {
      root.render(
        <FitDownloadFeedback
          key="close-test"
          message="TCX download started"
          lang="zh"
          copy={zh.fitFileViewer.page.viewer}
          onDismiss={onDismiss}
          invoker={null}
          format="tcx"
          entrySource="handoff_fit"
          dialogId={3}
        />,
      );
    });
    const closeBtn2 = document.body.querySelector<HTMLButtonElement>(
      `button[aria-label="${zh.fitFileViewer.page.viewer.close}"]`,
    )!;
    act(() => {
      closeBtn2.click();
    });
    expect(
      mocks.capture.mock.calls.find(
        ([name]) => name === "fit_viewer_first_download_prompt_dismissed",
      )?.[1],
    ).toMatchObject({
      reason: "close_button",
      dismiss_reason: "close_button",
      export_format: "tcx",
      entry_source: "handoff_fit",
    });

    // Test Escape dismiss reason.
    mocks.capture.mockReset();
    onDismiss.mockReset();
    act(() => {
      root.render(
        <FitDownloadFeedback
          key="esc-test"
          message="GPX download started"
          lang="zh"
          copy={zh.fitFileViewer.page.viewer}
          onDismiss={onDismiss}
          invoker={null}
          format="gpx"
          entrySource="inspect_file"
          dialogId={4}
        />,
      );
    });
    const dialog = document.body.querySelector('[role="dialog"]')!;
    act(() => {
      dialog.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(
      mocks.capture.mock.calls.find(
        ([name]) => name === "fit_viewer_first_download_prompt_dismissed",
      )?.[1],
    ).toMatchObject({
      reason: "escape",
      dismiss_reason: "escape",
      export_format: "gpx",
    });
  });

  it("suppresses duplicate tool_viewed in footer CalculatorPromo and tags footer_promo CTA", () => {
    mocks.postHogEnabled = true;
    const footerHref = buildFitViewerAppUrl({
      lang: "zh",
      ctaSource: "footer_promo",
    });

    act(() => {
      root.render(
        <NextIntlClientProvider locale="zh" timeZone="UTC" messages={zh}>
          <CalculatorPromo
            lang="zh"
            toolId="fit_file_viewer"
            namespace="toolExperience.files.promo"
            appHref={footerHref}
            suppressToolViewed
            ctaSource="footer_promo"
          />
        </NextIntlClientProvider>,
      );
    });

    expect(
      mocks.capture.mock.calls.filter(([name]) => name === "tool_viewed"),
    ).toHaveLength(0);

    const footerLink = document.body.querySelector<HTMLAnchorElement>(
      'a[href^="https://app.trainingload.ai/"]',
    )!;
    expect(footerLink.href).toBe(footerHref);
    expect(footerLink.target).toBe("_blank");
    expect(footerLink.rel).toBe("noopener noreferrer");

    act(() => {
      footerLink.click();
    });
    expect(mocks.capture).toHaveBeenCalledWith(
      "tool_app_cta_clicked",
      expect.objectContaining({
        tool_id: "fit_file_viewer",
        cta_placement: "tool_footer",
        action: "footer_promo",
        cta_source: "footer_promo",
        destination: "app_home",
        lang: "zh",
        locale: "zh",
      }),
    );

    // Disabled PostHog emits zero events while link remains operable.
    mocks.capture.mockReset();
    mocks.postHogEnabled = false;
    act(() => {
      footerLink.click();
    });
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it("keeps firstViewerDownload deduplicated in memory even without sessionStorage", () => {
    expect(firstViewerDownload()).toBe(true);
    expect(firstViewerDownload()).toBe(false);
  });
});
