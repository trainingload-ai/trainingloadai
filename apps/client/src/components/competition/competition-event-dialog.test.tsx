import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "../../../../../packages/messages/client-core/en.json";
import zhMessages from "../../../../../packages/messages/client-core/zh.json";
import type {
  CompetitionEvent,
  CompetitionImpactResponse,
} from "@/api/competition-events";
import { CompetitionEventDetails } from "./competition-event-dialog";

const mocks = vi.hoisted(() => ({
  locale: "zh" as "zh" | "en",
  response: null as CompetitionImpactResponse | null,
}));

function lookupMessage(
  catalog: Record<string, unknown>,
  namespace: string,
  key: string,
  values?: Record<string, string | number>,
): string {
  const parts = [namespace, ...key.split(".")];
  let cursor: unknown = catalog;
  for (const part of parts) {
    if (!cursor || typeof cursor !== "object") return key;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  if (typeof cursor !== "string") return key;
  if (!values) return cursor;
  return cursor.replace(/\{(\w+)\}/g, (_, name: string) =>
    name in values ? String(values[name]) : `{${name}}`,
  );
}

vi.mock("next-intl", () => ({
  useLocale: () => (mocks.locale === "zh" ? "zh-CN" : "en-US"),
  useTranslations:
    (namespace: string) =>
    (key: string, values?: Record<string, string | number>) => {
      const catalog =
        mocks.locale === "zh"
          ? (zhMessages as Record<string, unknown>)
          : (enMessages as Record<string, unknown>);
      return lookupMessage(catalog, namespace, key, values);
    },
}));

vi.mock("@/api/competition-events", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/api/competition-events")>();
  return {
    ...actual,
    getCurrentCompetitionImpact: vi.fn(async () => mocks.response),
  };
});

const event: CompetitionEvent = {
  id: "competition-1",
  title: "秋季 10 公里测试跑",
  sportType: "RUN",
  sportDefinitionCode: null,
  sportDefinition: null,
  distanceMeters: 10_000,
  startDate: "2027-03-21",
  endDate: null,
  startTimeMinute: null,
  timezone: "Asia/Shanghai",
  importance: "MEDIUM",
  goalType: "FINISH",
  targetTimeSeconds: null,
  location: null,
  notes: null,
  status: "PLANNED",
  source: "MANUAL",
  version: 1,
  createdAt: "2026-10-13T00:00:00.000Z",
  updatedAt: "2026-10-13T00:00:00.000Z",
};

function impactResponse(
  status: "SUCCESS" | "FALLBACK",
  reasoningSummary?: string,
) {
  const fallback = status === "FALLBACK";
  return {
    assessmentId: fallback ? null : "assessment-1",
    status,
    cacheHit: false,
    assessedAt: "2026-10-13T00:00:00.000Z",
    confidence: fallback ? 0 : 0.75,
    fallbackVersion: fallback ? "competition-impact-fallback-v2" : null,
    events: [
      {
        id: event.id,
        title: event.title,
        startDate: event.startDate,
        endDate: event.endDate,
        importance: event.importance,
        sportType: event.sportType,
        distanceMeters: event.distanceMeters,
      },
    ],
    result: {
      eventAssessments: [
        {
          eventId: event.id,
          relevant: true,
          confidence: fallback ? 0 : 0.75,
          currentImpactLevel: "MEDIUM" as const,
          influenceWindow: {
            startDate: "2027-02-21",
            endDate: "2027-03-28",
            preEventWeeks: 4,
            postEventWeeks: 1,
          },
          phases: [],
          constraints: [],
          reasoningSummary:
            reasoningSummary ??
            "按你目前周均 ~2 次、最长 31 分钟的底子，距离 10 公里测试跑还有 12 周，稳步推进完全可以顺利完赛，核心短板是单次耐力还偏短。",
          evidence: [],
          assumptions: [],
          riskFlags: fallback ? ["AI_ASSESSMENT_UNAVAILABLE"] : [],
        },
      ],
      combinedImpact: {
        overallLevel: "MEDIUM" as const,
        conflicts: [],
        strategySummary: "稳步打牢有氧基础并保护赛前减量与赛后恢复。",
      },
    },
  } satisfies CompetitionImpactResponse;
}

function renderDetails() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <CompetitionEventDetails event={event} />
    </QueryClientProvider>,
  );
}

describe("CompetitionEventDetails", () => {
  beforeEach(() => {
    mocks.locale = "zh";
    mocks.response = impactResponse("SUCCESS");
  });

  it("renders Trainingload.ai 教练评估 with prep & recovery window and omits machine-report fields in zh", async () => {
    renderDetails();

    expect(
      await screen.findByText(/稳步推进完全可以顺利完赛/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Trainingload.ai 教练评估" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/备赛与恢复周期：/)).toBeInTheDocument();

    expect(screen.queryByText("个性化评估")).not.toBeInTheDocument();
    expect(screen.queryByText("保守规则")).not.toBeInTheDocument();
    expect(screen.queryByText("当前影响")).not.toBeInTheDocument();
    expect(screen.queryByText("判断把握")).not.toBeInTheDocument();
    expect(screen.queryByText("75%")).not.toBeInTheDocument();
  });

  it("renders Trainingload.ai Coach Assessment with prep & recovery window and omits machine-report fields in en", async () => {
    mocks.locale = "en";
    mocks.response = impactResponse(
      "SUCCESS",
      "With your recent base of ~2 sessions a week, finishing this 10 km race is well within reach once you extend your longest run.",
    );
    renderDetails();

    expect(
      await screen.findByText(/finishing this 10 km race is well within reach/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Trainingload.ai Coach Assessment" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Prep & recovery window:/)).toBeInTheDocument();

    expect(screen.queryByText("Personalized assessment")).not.toBeInTheDocument();
    expect(screen.queryByText("Conservative rules")).not.toBeInTheDocument();
    expect(screen.queryByText("Current impact")).not.toBeInTheDocument();
    expect(screen.queryByText("Confidence")).not.toBeInTheDocument();
    expect(screen.queryByText("75%")).not.toBeInTheDocument();
  });

  it("renders natural fallback coach assessment without fallback badge or 0% confidence", async () => {
    mocks.locale = "zh";
    mocks.response = impactResponse(
      "FALLBACK",
      "目前还没有你的近期训练记录，但距离这场 10 公里比赛还有 12 周，稳步起步完全来得及。",
    );
    renderDetails();

    expect(
      await screen.findByText(/距离这场 10 公里比赛还有 12 周/),
    ).toBeInTheDocument();
    expect(screen.getByText(/备赛与恢复周期：/)).toBeInTheDocument();
    expect(screen.queryByText("保守规则")).not.toBeInTheDocument();
    expect(screen.queryByText("个性化评估")).not.toBeInTheDocument();
    expect(screen.queryByText("当前影响")).not.toBeInTheDocument();
    expect(screen.queryByText("判断把握")).not.toBeInTheDocument();
    expect(screen.queryByText("0%")).not.toBeInTheDocument();
  });
});
