import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import type { Activity } from "@/api/activities";
import requestConfig from "@/i18n/request";
import { ActivityStrengthSection } from "./ActivityStrengthSection";
import { useQuery } from "@tanstack/react-query";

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

vi.mock("@tanstack/react-query", () => ({
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: vi.fn(() => ({
    isLoading: false,
    data: {
      activityId: 42,
      activityHashId: "fr955-strength",
      exercises: [
        {
          id: "exercise-1",
          name: "Barbell deadlift",
          sets: [
            {
              id: "set-1",
              setIndex: 0,
              sourceSequenceIndex: 8,
              setType: "WORK",
              completedReps: 10,
              completedDurationSeconds: 46,
              restAfterSeconds: 269,
              load: { kind: "ABSOLUTE", value: 40, unit: "KG" },
              completedAt: "2026-11-03T19:51:02.000Z",
              source: "FIT",
            },
          ],
        },
      ],
      summary: {
        kind: "STRENGTH_ACTUAL",
        exerciseCount: 1,
        setCount: 1,
        completedSetCount: 1,
        workingSetCount: 1,
        completedReps: 10,
        timedSetSeconds: 46,
        volumeLoadKg: 400,
        volumeLoadLb: 0,
      },
      planned: null,
    },
  })),
}));

vi.mock("@/api/activity", () => ({
  fetchActivityStrength: vi.fn(),
}));

const activity: Activity = {
  hashId: "fr955-strength",
  sportType: "UNKNOWN",
  sportDefinitionCode: "STRENGTH_TRAINING",
};

type TestLocale = "zh" | "zh-hant" | "fr";
const catalogs = {} as Record<TestLocale, AbstractIntlMessages>;
beforeAll(async () => {
  await Promise.all(
    (["zh", "zh-hant", "fr"] as const).map(async (locale) => {
      const config = await requestConfig({
        requestLocale: Promise.resolve(locale),
      } as never);
      catalogs[locale] = config.messages as AbstractIntlMessages;
    }),
  );
});

function localizedSection(
  locale: TestLocale = "zh",
  currentActivity: Activity = activity,
  showPlanned = true,
  presentation: "page" | "embedded" = "page",
  readOnly = false,
) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={catalogs[locale]}
      timeZone="UTC"
    >
      <ActivityStrengthSection
        activity={currentActivity}
        showPlanned={showPlanned}
        presentation={presentation}
        readOnly={readOnly}
      />
    </NextIntlClientProvider>
  );
}

afterEach(cleanup);

describe("ActivityStrengthSection", () => {
  it("embeds recorded sets without the record header or technical source labels", () => {
    render(localizedSection("zh", activity, false, "embedded"));
    expect(screen.getByText("10 次 · 46s")).toBeVisible();
    expect(screen.getByText("40kg")).toBeVisible();
    expect(screen.getByText("休息 269s")).toBeVisible();
    expect(screen.queryByText("力量训练记录")).not.toBeInTheDocument();
    expect(screen.queryByText("只读")).not.toBeInTheDocument();
    expect(screen.queryByText("FIT")).not.toBeInTheDocument();
    expect(screen.queryByText("已完成 1/1 组 · 10 次")).not.toBeInTheDocument();
  });

  it("does not show zero sets when the source did not provide set details", () => {
    vi.mocked(useQuery).mockReturnValueOnce({
      isLoading: false,
      data: {
        activityId: 42,
        activityHashId: "strength-summary",
        exercises: [],
        planned: null,
        detailsAvailability: "UNKNOWN",
        summary: {
          kind: "STRENGTH_ACTUAL",
          exerciseCount: 0,
          setCount: 0,
          completedSetCount: 0,
          workingSetCount: 0,
          completedReps: 0,
          timedSetSeconds: 0,
          volumeLoadKg: 0,
          volumeLoadLb: 0,
        },
      },
    } as ReturnType<typeof useQuery>);
    const view = render(
      localizedSection("zh", {
        ...activity,
        hashId: "strength-summary",
      }),
    );
    expect(screen.queryByText("已完成 0/0 组 · 0 次")).not.toBeInTheDocument();
    expect(screen.getByText("—")).toBeVisible();
    view.unmount();
  });
  it("displays FIT strength facts including reps, active duration, rest, and load", () => {
    render(localizedSection());

    expect(screen.getByText("力量训练记录")).toBeVisible();
    expect(screen.getByText("已完成 1/1 组 · 10 次")).toBeVisible();
    expect(screen.getByText("动作 46s · 休息 269s")).toBeVisible();
    expect(screen.getByText("实际: 10 次 · 46s")).toBeVisible();
    expect(screen.getByText("休息 269s")).toBeVisible();
    expect(screen.getByText("40kg")).toBeVisible();
    expect(screen.getByText("FIT")).toBeVisible();
    expect(screen.getByText("已完成容量: 400 kg")).toBeVisible();
  });
  it("updates labels and accessibility text when switching to French and Traditional Chinese", () => {
    const view = render(localizedSection());
    expect(screen.getByText("力量训练记录")).toBeVisible();

    view.rerender(localizedSection("fr"));
    expect(screen.getByText("Journal de musculation")).toBeVisible();
    expect(screen.getByText("1/1 séries · 10 répétitions")).toBeVisible();
    expect(screen.getByText("Réalisé : 10 répétitions · 46s")).toBeVisible();
    expect(screen.getByText("Effort 46s · Repos 269s")).toBeVisible();
    expect(screen.getByText("Volume réalisé : 400 kg")).toBeVisible();
    expect(screen.getByLabelText("Terminé")).toBeVisible();
    expect(screen.queryByText("力量训练记录")).not.toBeInTheDocument();

    view.rerender(localizedSection("zh-hant"));
    expect(screen.getByText("肌力訓練紀錄")).toBeVisible();
    expect(screen.getByText("實際: 10 次 · 46s")).toBeVisible();
    expect(screen.getByText("動作 46s · 休息 269s")).toBeVisible();
    expect(screen.getByText("已完成訓練量: 400 kg")).toBeVisible();
  });

  it("localizes loading text", () => {
    vi.mocked(useQuery).mockReturnValueOnce({ isLoading: true } as ReturnType<
      typeof useQuery
    >);
    render(localizedSection("fr"));
    expect(
      screen.getByText("Chargement du journal de musculation…"),
    ).toBeVisible();
  });

  it("localizes planned loads, missing actual records, and completion status", () => {
    vi.mocked(useQuery).mockReturnValueOnce({
      isLoading: false,
      data: {
        exercises: [],
        summary: {
          completedSetCount: 0,
          setCount: 0,
          completedReps: 0,
          volumeLoadKg: 0,
          volumeLoadLb: 0,
        },
        planned: {
          summary: { workingSetCount: 3, plannedSessionRpe: 7 },
          structure: {
            exercises: [
              {
                name: "Custom exercise",
                setGroups: [
                  {
                    id: "open",
                    setCount: 1,
                    setType: "WORK",
                    load: { kind: "OPEN" },
                  },
                  {
                    id: "bodyweight",
                    setCount: 1,
                    setType: "WORK",
                    load: { kind: "BODYWEIGHT" },
                  },
                  {
                    id: "assisted",
                    setCount: 1,
                    setType: "WORK",
                    load: {
                      kind: "BODYWEIGHT_OFFSET",
                      direction: "ASSISTED",
                      value: 10,
                      unit: "KG",
                    },
                  },
                ].map((group) => ({
                  ...group,
                  prescription: { kind: "REPS", repsMin: 5, repsMax: 5 },
                })),
              },
            ],
          },
        },
      },
    } as ReturnType<typeof useQuery>);
    render(localizedSection("fr"));
    expect(screen.getByText("Plan : 3 séries de travail")).toBeVisible();
    expect(screen.getByText("Ressenti 7")).toBeVisible();
    expect(screen.getByText("Charge libre")).toBeVisible();
    expect(screen.getByText("Poids du corps")).toBeVisible();
    expect(screen.getByText("Assistance 10kg")).toBeVisible();
    expect(screen.getAllByText("Réalisé : Non enregistré")).toHaveLength(3);
    expect(screen.getAllByLabelText("Non terminé")).toHaveLength(3);
  });
  it("shows only recorded facts when embedded in a workout Activity tab", () => {
    vi.mocked(useQuery).mockReturnValueOnce({
      isLoading: false,
      data: {
        exercises: [
          {
            name: "Recorded deadlift",
            sets: [
              {
                setIndex: 0,
                plannedSetGroupId: "planned-heavy",
                setType: "WORK",
                completedReps: 8,
                completedAt: "2026-12-08T01:00:00Z",
                load: { kind: "ABSOLUTE", value: 40, unit: "KG" },
                source: "APP",
              },
            ],
          },
        ],
        summary: {
          completedSetCount: 1,
          setCount: 1,
          completedReps: 8,
          volumeLoadKg: 320,
          volumeLoadLb: 0,
        },
        planned: {
          summary: { workingSetCount: 4, plannedSessionRpe: 7 },
          structure: {
            exercises: [
              {
                name: "Planned deadlift",
                setGroups: [
                  {
                    id: "planned-heavy",
                    setCount: 4,
                    setType: "WORK",
                    prescription: { kind: "REPS", repsMin: 10, repsMax: 12 },
                    load: { kind: "ABSOLUTE", value: 60, unit: "KG" },
                  },
                ],
              },
            ],
          },
        },
      },
    } as ReturnType<typeof useQuery>);
    render(localizedSection("zh", activity, false));
    expect(screen.getByText("8 次")).toBeVisible();
    expect(screen.getByText("40kg")).toBeVisible();
    expect(screen.queryByText("60kg")).not.toBeInTheDocument();
    expect(screen.queryByText("10-12")).not.toBeInTheDocument();
    expect(screen.queryByText(/计划:|体感/)).not.toBeInTheDocument();
  });
  it("does not fill in unrecorded exercises from a linked prescription in actual-only mode", () => {
    vi.mocked(useQuery).mockReturnValueOnce({
      isLoading: false,
      data: {
        exercises: [],
        summary: {
          completedSetCount: 0,
          setCount: 0,
          completedReps: 0,
          volumeLoadKg: 0,
          volumeLoadLb: 0,
        },
        planned: {
          summary: { workingSetCount: 1 },
          structure: { exercises: [{ name: "Planned only", setGroups: [] }] },
        },
      },
    } as ReturnType<typeof useQuery>);
    render(localizedSection("zh", activity, false));
    expect(screen.queryByText("Planned only")).not.toBeInTheDocument();
  });

  it("forwards readOnly to ActivityStrengthFusionBadge so read-only previews never expose unmerge (P2-4)", () => {
    const fusedActivity: Activity = {
      ...activity,
      strengthFusion: {
        fusionId: "fusion-ro-1",
        physiologyProvider: "garmin",
        strengthProvider: "hevy",
        canUnmerge: true,
      },
    };
    render(localizedSection("zh", fusedActivity, true, "page", true));

    const badgeButton = screen.getByRole("button", { name: /Garmin.*Hevy/ });
    fireEvent.click(badgeButton);

    expect(screen.getByText("数据来源说明")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "拆分为两条独立活动" }),
    ).not.toBeInTheDocument();
  });
});
