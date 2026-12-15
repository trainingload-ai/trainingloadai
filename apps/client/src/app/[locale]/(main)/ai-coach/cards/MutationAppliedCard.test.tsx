import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import zh from "../../../../../../../../packages/messages/client-core/zh.json";
import en from "../../../../../../../../packages/messages/client-core/en.json";
import ja from "../../../../../../../../packages/messages/client-core/ja.json";
import { invalidateAfterCoachActionUndo } from "@/lib/query-invalidation";
import { queryKeys } from "@/lib/query-keys";
import {
  MutationAppliedCard,
  resolveMutationEntityLink,
  type MutationAppliedToolResult,
} from "./MutationAppliedCard";
import {
  CoachActivityPreviewContext,
  CoachConversationVariantContext,
  CoachSidePanelDismissContext,
} from "../coach-preview-panel";

afterEach(cleanup);

const result: MutationAppliedToolResult = {
  kind: "mutation_applied",
  ok: true,
  type: "PLAN_LIFECYCLE",
  riskTier: "HIGH",
  actionId: "receipt",
  summary: "Plan complete: Base.",
  undoUntil: null,
  payload: { action: "complete", title: "Base" },
};
describe("localized lifecycle receipt", () => {
  it.each([
    ["zh", zh, "已完成计划 · Base"],
    ["en", en, "Plan completed · Base"],
  ] as const)(
    "renders persisted structured data in %s",
    (locale, messages, expected) => {
      render(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <MutationAppliedCard result={result} />
        </NextIntlClientProvider>,
      );
      expect(screen.getByText(expected)).toBeVisible();
      expect(screen.queryByText(result.summary)).toBeNull();
    },
  );
  it("retains the summary for legacy receipts without an action payload", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <MutationAppliedCard result={{ ...result, payload: null }} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText(result.summary)).toBeVisible();
  });
  it("renders a competition title instead of the server audit summary", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <MutationAppliedCard
          result={{
            ...result,
            type: "COMPETITION_EVENT_MUTATION",
            summary: "update competition event 秋季合成骑行测试赛",
            payload: {
              action: "UPDATE",
              event: { title: "秋季合成骑行测试赛" },
            },
          }}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("秋季合成骑行测试赛")).toBeVisible();
    expect(
      screen.queryByText("update competition event 秋季合成骑行测试赛"),
    ).toBeNull();
  });
  it("localizes legacy competition action history without a payload", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <MutationAppliedCard
          result={{
            ...result,
            type: "COMPETITION_EVENT_MUTATION",
            summary: "create competition event 秋季合成骑行测试赛",
            payload: null,
          }}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("秋季合成骑行测试赛")).toBeVisible();
  });

  it("renders a direct entity navigation link for activity, health, and competition receipts without shell tabs", () => {
    const dismiss = vi.fn();
    const { rerender } = render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <CoachSidePanelDismissContext.Provider value={dismiss}>
          <MutationAppliedCard
            result={{
              ...result,
              type: "ACTIVITY_META_UPDATE",
              riskTier: "LOW",
              summary: 'Updated notes on "Morning Run".',
              undoUntil: new Date(Date.now() + 30_000).toISOString(),
              payload: { hashId: "act-999", description: "Felt smooth" },
            }}
          />
        </CoachSidePanelDismissContext.Provider>
      </NextIntlClientProvider>,
    );

    const link = screen.getByRole("link", { name: "查看详情" });
    expect(link).toHaveAttribute("href", "/zh/activities/act-999");
    expect(screen.getByText("已更新「上午跑步」的活动备注")).toBeVisible();
    expect(screen.queryByText('Updated notes on "Morning Run".')).toBeNull();
    expect(screen.getByRole("button", { name: "撤销" })).toBeVisible();
    fireEvent.click(link);
    expect(dismiss).toHaveBeenCalledTimes(1);

    rerender(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <MutationAppliedCard
          result={{
            ...result,
            type: "USER_BODY_METRIC_UPDATE",
            riskTier: "LOW",
            summary: "Recorded weight 68.5 kg",
            undoUntil: null,
            payload: { valueKg: 68.5, effectiveDate: "2026-12-10" },
          }}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("已记录 2026-12-10 的体重：68.5 kg")).toBeVisible();
    expect(screen.queryByText("Recorded weight 68.5 kg")).toBeNull();
    expect(screen.getByRole("link", { name: "查看详情" })).toHaveAttribute(
      "href",
      "/zh",
    );

    expect(
      resolveMutationEntityLink({
        type: "USER_THRESHOLD_UPDATE",
        payload: { metricType: "FTP", value: 265 },
      }),
    ).toEqual({ href: "/account#zones" });

    expect(
      resolveMutationEntityLink({
        type: "COMPETITION_EVENT_MUTATION",
        payload: {
          action: "CREATE",
          event: { id: "ev-7", startDate: "2027-04-18", title: "Spring Half" },
        },
      }),
    ).toEqual({ href: "/competitions?eventId=ev-7&year=2027" });
  });

  it("hides the entity link once the receipt is undone", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <MutationAppliedCard
          undone
          result={{
            ...result,
            type: "ACTIVITY_SESSION_RPE",
            riskTier: "LOW",
            summary: "Saved session RPE 6",
            undoUntil: null,
            payload: { hashId: "act-123", sessionRpe: 6 },
          }}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole("link", { name: "查看详情" })).toBeNull();
  });

  it("uses unified card background and elevation matching other Coach cards", () => {
    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <MutationAppliedCard result={result} dense />
      </NextIntlClientProvider>,
    );
    const card = container.querySelector('[data-coach-card="result"]');
    expect(card).not.toBeNull();
    expect(card?.className).toContain("bg-card");
    expect(card?.className).toContain("shadow-card");
  });

  it("opens activity receipts in the /ai-coach split preview panel instead of navigating away, while embedded side panel links directly", () => {
    const openActivity = vi.fn();
    const dismiss = vi.fn();
    const activityReceipt: MutationAppliedToolResult = {
      ...result,
      type: "ACTIVITY_LINK",
      riskTier: "LOW",
      summary: "已将阈值巡航间歇关联至 2026-12-08 计划课表",
      undoUntil: new Date(Date.now() + 30_000).toISOString(),
      payload: { hashId: "act-split-1", workoutId: "wk-1" },
    };

    const { rerender } = render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <CoachConversationVariantContext.Provider value="page">
          <CoachActivityPreviewContext.Provider value={openActivity}>
            <MutationAppliedCard result={activityReceipt} />
          </CoachActivityPreviewContext.Provider>
        </CoachConversationVariantContext.Provider>
      </NextIntlClientProvider>,
    );

    const viewBtn = screen.getByRole("button", { name: "查看详情" });
    expect(screen.queryByRole("link", { name: "查看详情" })).toBeNull();
    fireEvent.click(viewBtn);
    expect(openActivity).toHaveBeenCalledWith(
      { kind: "activity_detail", hashId: "act-split-1", section: "overview" },
      "已将阈值巡航间歇关联至 2026-12-08 计划课表",
    );

    rerender(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <CoachConversationVariantContext.Provider value="embedded">
          <CoachSidePanelDismissContext.Provider value={dismiss}>
            <CoachActivityPreviewContext.Provider value={openActivity}>
              <MutationAppliedCard result={activityReceipt} />
            </CoachActivityPreviewContext.Provider>
          </CoachSidePanelDismissContext.Provider>
        </CoachConversationVariantContext.Provider>
      </NextIntlClientProvider>,
    );
    const link = screen.getByRole("link", { name: "查看详情" });
    expect(link).toHaveAttribute("href", "/zh/activities/act-split-1");
    fireEvent.click(link);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("invalidates both activity and plan/calendar queries when undoing ACTIVITY_LINK or ACTIVITY_UNLINK", async () => {
    for (const actionType of ["ACTIVITY_LINK", "ACTIVITY_UNLINK"] as const) {
      const qc = new QueryClient();
      const spy = vi.spyOn(qc, "invalidateQueries");
      await invalidateAfterCoachActionUndo(qc, actionType);
      const keys = spy.mock.calls.map(([arg]) => arg?.queryKey);
      expect(keys).toContainEqual(["scheduled-workouts"]);
      expect(keys).toContainEqual(queryKeys.plans.active());
      expect(keys).toContainEqual(queryKeys.activity.planLink());
      expect(keys).toContainEqual(queryKeys.root.activity);
    }
  });

  it.each([
    ["zh", zh, "已为「晚间跑步」记录主观疲劳 RPE 1"],
    ["en", en, 'Saved session RPE 1 for "Evening Running".'],
    ["ja", ja, "「夕方のランニング」のセッションRPEを 1 として記録しました"],
  ] as const)(
    "localizes ACTIVITY_SESSION_RPE structured and legacy receipts in %s without hardcoded English",
    (locale, messages, expected) => {
      const { rerender } = render(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <MutationAppliedCard
            result={{
              ...result,
              type: "ACTIVITY_SESSION_RPE",
              riskTier: "LOW",
              summary: 'Saved session RPE 1 on "Evening Run".',
              undoUntil: null,
              payload: {
                hashId: "act-evening",
                activityId: 99,
                sessionRpe: 1,
                activityName: "Evening Run",
                sportType: "RUN",
                unchanged: false,
              },
            }}
          />
        </NextIntlClientProvider>,
      );
      expect(screen.getByText(expected)).toBeVisible();
      if (locale !== "en") {
        expect(screen.queryByText(/Saved session RPE/i)).toBeNull();
        expect(screen.queryByText(/Evening Run/)).toBeNull();
      }

      // Persisted legacy receipt without activityName in payload must also localize cleanly
      rerender(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <MutationAppliedCard
            result={{
              ...result,
              type: "ACTIVITY_SESSION_RPE",
              riskTier: "LOW",
              summary: 'Saved session RPE 1 on "Evening Run".',
              undoUntil: null,
              payload: {
                hashId: "act-evening",
                activityId: 99,
                sessionRpe: 1,
              },
            }}
          />
        </NextIntlClientProvider>,
      );
      expect(screen.getByText(expected)).toBeVisible();
      if (locale !== "en") {
        expect(screen.queryByText(/Saved session RPE/i)).toBeNull();
      }
    },
  );

  it("localizes cleared/unchanged RPE, cleared notes, and threshold updates in zh", () => {
    const { rerender } = render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <MutationAppliedCard
          result={{
            ...result,
            type: "ACTIVITY_SESSION_RPE",
            riskTier: "LOW",
            summary: 'Cleared session RPE on "Evening Run".',
            undoUntil: null,
            payload: {
              hashId: "act-evening",
              activityId: 99,
              sessionRpe: null,
              activityName: "Evening Run",
              sportType: "RUN",
              unchanged: false,
            },
          }}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("已清除「晚间跑步」的主观疲劳记录")).toBeVisible();
    expect(screen.queryByText(/Cleared session RPE/i)).toBeNull();

    rerender(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <MutationAppliedCard
          result={{
            ...result,
            type: "ACTIVITY_META_UPDATE",
            riskTier: "LOW",
            summary: 'Cleared notes on "Morning Run".',
            undoUntil: null,
            payload: {
              hashId: "act-morning",
              activityId: 100,
              description: null,
              activityName: "Morning Run",
              sportType: "RUN",
              unchanged: false,
            },
          }}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("已清空「上午跑步」的活动备注")).toBeVisible();
    expect(screen.queryByText(/Cleared notes/i)).toBeNull();

    rerender(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <MutationAppliedCard
          result={{
            ...result,
            type: "USER_THRESHOLD_UPDATE",
            riskTier: "HIGH",
            summary: "CYCLING FTP: 265 W",
            undoUntil: null,
            payload: {
              sport: "CYCLING",
              effectiveDate: "2026-12-15",
              changes: [{ metric: "FTP", value: 265, unit: "W" }],
            },
          }}
        />
      </NextIntlClientProvider>,
    );
    expect(
      screen.getByText("骑行 · 功能性阈值功率: 265 W (2026-12-15)"),
    ).toBeVisible();
    expect(screen.queryByText("CYCLING FTP: 265 W")).toBeNull();
  });
});
