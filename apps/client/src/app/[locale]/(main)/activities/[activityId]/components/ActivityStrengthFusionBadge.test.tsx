import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Activity } from "@/api/activities";
import { unmergeActivityStrengthFusion } from "@/api/activity";
import requestConfig from "@/i18n/request";
import { ActivityStrengthFusionBadge } from "./ActivityStrengthFusionBadge";
import { toast } from "sonner";

vi.mock("next-intl/server", () => ({
  getRequestConfig: (config: unknown) => config,
}));
vi.mock("@deployment/managed-messages", () => ({
  loadDeploymentMessages: async (_locale: string, core: object) => core,
}));
vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: { timezone: "Asia/Shanghai" } }),
}));
vi.mock("@/lib/store", () => ({
  useStore: () => ({ timeFormat: "24h" }),
}));
vi.mock("@/api/activity", () => ({
  unmergeActivityStrengthFusion: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const fusedActivity: Activity = {
  hashId: "fused-1",
  activityName: "Push Day A",
  sportType: "STRENGTH",
  sportDefinitionCode: "STRENGTH_TRAINING",
  startTime: "2026-12-20T10:00:00.000Z",
  timezone: "Asia/Shanghai",
  duration: 3600,
  thirdPartyProvider: "garmin",
  strengthFusion: {
    fusionId: "fusion-1",
    physiologyProvider: "garmin",
    strengthProvider: "hevy",
    canUnmerge: true,
    physiologyStartedAt: "2026-12-20T10:00:00.000Z",
    physiologyDurationSeconds: 3600,
    strengthExerciseCount: 5,
    strengthSetCount: 18,
    strengthVolumeLoadKg: 4250,
    strengthVolumeLoadLb: 0,
  },
};

const catalogs = {} as Record<"zh" | "en", AbstractIntlMessages>;
beforeAll(async () => {
  await Promise.all(
    (["zh", "en"] as const).map(async (locale) => {
      const config = await requestConfig({
        requestLocale: Promise.resolve(locale),
      } as never);
      catalogs[locale] = config.messages as AbstractIntlMessages;
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderBadge(
  locale: "zh" | "en" = "zh",
  props?: { activity?: Activity; readOnly?: boolean },
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider
        locale={locale}
        messages={catalogs[locale]}
        timeZone="Asia/Shanghai"
      >
        <ActivityStrengthFusionBadge
          activity={props?.activity ?? fusedActivity}
          readOnly={props?.readOnly}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...utils, invalidateSpy };
}

describe("ActivityStrengthFusionBadge", () => {
  it("renders dual-source provider icons, opens source breakdown popover, and confirms unmerge", async () => {
    vi.mocked(unmergeActivityStrengthFusion).mockResolvedValueOnce({
      fusionId: "fusion-1",
      status: "UNMERGED",
      survivorActivityId: 10,
      survivorActivityHashId: "fused-1",
      restoredActivityId: 11,
      restoredActivityHashId: "restored-1",
    });

    const { container, invalidateSpy } = renderBadge("zh");

    expect(container.querySelector('[data-provider-logo="garmin"]')).not.toBeNull();
    expect(container.querySelector('[data-provider-logo="hevy"]')).not.toBeNull();

    const trigger = screen.getByRole("button", {
      name: /Garmin.*Hevy/,
    });
    expect(trigger).toBeVisible();
    expect(trigger.className).not.toContain("border-border");

    fireEvent.click(trigger);

    expect(screen.getByText("数据来源说明")).toBeVisible();
    expect(screen.getByText("心率与负荷来源")).toBeVisible();
    expect(screen.getByText("动作与组数来源")).toBeVisible();
    expect(screen.getByText("Garmin")).toBeVisible();
    expect(screen.getByText("Hevy")).toBeVisible();
    expect(screen.getByText(/5 个动作 · 18 组 · 4250 kg/)).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "拆分为两条独立活动" }));

    expect(screen.getByText("拆分为两条独立活动？")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "确认拆分" }));

    await waitFor(() => {
      expect(unmergeActivityStrengthFusion).toHaveBeenCalledWith("fused-1");
    });
    expect(toast.success).toHaveBeenCalledWith("已拆分为两条独立活动");
    expect(invalidateSpy).toHaveBeenCalled();
  });

  it("hides split button in readOnly mode while still showing source breakdown", () => {
    renderBadge("en", { readOnly: true });

    fireEvent.click(screen.getByRole("button", { name: /Garmin.*Hevy/ }));
    expect(screen.getByText("Data source breakdown")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Split into two activities" }),
    ).not.toBeInTheDocument();
  });

  it("maps manual to sourceManual + PenLineIcon and upload/file to sourceUpload + Upload01Icon (P2-7)", () => {
    const manualAndUploadActivity: Activity = {
      ...fusedActivity,
      strengthFusion: {
        fusionId: "fusion-manual-upload",
        physiologyProvider: "upload",
        strengthProvider: "manual",
        canUnmerge: false,
      },
    };
    const { container } = renderBadge("zh", {
      activity: manualAndUploadActivity,
    });

    expect(
      container.querySelector('[data-fusion-source-icon="upload"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-fusion-source-icon="manual"]'),
    ).not.toBeNull();

    const trigger = screen.getByRole("button", {
      name: /手动上传.*手动记录/,
    });
    fireEvent.click(trigger);

    expect(screen.getByText("手动上传")).toBeVisible();
    expect(screen.getByText("手动记录")).toBeVisible();
  });
});
