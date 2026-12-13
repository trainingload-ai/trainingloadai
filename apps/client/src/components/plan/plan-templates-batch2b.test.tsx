import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RUN_PLAN_TEMPLATES,
  buildPlanTemplateDraft,
} from "@shared/plan-templates";
import {
  alignTemplateEffectiveStartDate,
  projectTemplateWorkoutDate,
} from "./plan-template-dialog-model";
import {
  clearPendingTemplateImportAttempts,
  executeIdempotentTemplateImport,
} from "@/lib/plan-write-attempt";
import { CalendarCreateWorkoutSheet } from "@/app/[locale]/(main)/calendar/components/calendar-create-workout-sheet";

const createPlanWorkoutMock = vi.fn();
const getActivePlanMock = vi.fn();

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: vi.fn(async () => undefined),
}));

vi.mock("@/api/plans", () => ({
  getActivePlan: (...args: unknown[]) => getActivePlanMock(...args),
  createPlanWorkout: (...args: unknown[]) => createPlanWorkoutMock(...args),
}));

vi.mock("@/components/plan/WorkoutEditorSheet", () => ({
  WorkoutEditorSheet: ({
    open,
    onSave,
  }: {
    open: boolean;
    onSave: (payload: {
      sportType: "RUN";
      text: string;
      notes: string;
      name: string;
    }) => Promise<void>;
  }) =>
    open ? (
      <div>
        <button
          type="button"
          onClick={() =>
            void onSave({
              sportType: "RUN",
              text: "Easy 30m",
              notes: "Keep relaxed",
              name: "Easy Run",
            }).catch(() => undefined)
          }
        >
          save-same
        </button>
        <button
          type="button"
          onClick={() =>
            void onSave({
              sportType: "RUN",
              text: "Tempo 40m",
              notes: "Changed",
              name: "Tempo Run",
            }).catch(() => undefined)
          }
        >
          save-changed
        </button>
      </div>
    ) : null,
}));

afterEach(() => {
  cleanup();
  clearPendingTemplateImportAttempts();
  vi.clearAllMocks();
});

describe("Plan Templates & Manual Create Batch 2B (Standards:S08, IM01, Standards:S09, Spec:S12)", () => {
  describe("Standards:S08: projectTemplateWorkoutDate matches buildPlanTemplateDraft across all official templates", () => {
    it("matches server calendar dates for 100% of workouts across all RUN_PLAN_TEMPLATES and variants", () => {
      let checked = 0;
      for (const template of RUN_PLAN_TEMPLATES) {
        for (const variant of template.variants) {
          const days =
            variant.trainingDaysPerWeek === 3
              ? [2, 4, 7]
              : variant.trainingDaysPerWeek === 4
                ? [2, 4, 6, 7]
                : variant.trainingDaysPerWeek === 5
                  ? [1, 2, 4, 6, 7]
                  : [1, 2, 3, 4, 6, 7].slice(0, variant.trainingDaysPerWeek);
          const longRunWeekday = Math.max(...days);
          const requestedStartDate = "2026-12-16"; // Wednesday (non-Monday stress test)
          const effectiveStartDate = alignTemplateEffectiveStartDate(
            requestedStartDate,
            {
              scheduleVersion: template.scheduleVersion,
              longRunWeekday,
            },
          );
          const draft = buildPlanTemplateDraft({
            template,
            variant,
            locale: "en",
            preferredWeekdays: days,
            requestedStartDate: effectiveStartDate,
          });
          variant.workouts.forEach((workout, idx) => {
            const draftWorkout = draft.workouts[idx]!;
            const expectedDate = new Date(`${effectiveStartDate}T00:00:00.000Z`);
            expectedDate.setUTCDate(
              expectedDate.getUTCDate() +
                (draftWorkout.weekIndex - 1) * 7 +
                draftWorkout.dayIndex -
                1,
            );
            const expectedYmd = expectedDate.toISOString().slice(0, 10);
            const projected = projectTemplateWorkoutDate(
              requestedStartDate,
              workout.weekIndex,
              workout.slotIndex,
              days,
              {
                scheduleVersion: template.scheduleVersion,
                longRunWeekday,
              },
            );
            expect(projected).toBe(expectedYmd);
            checked += 1;
          });
        }
      }
      expect(checked).toBeGreaterThan(500);
    });
  });

  describe("IM01 + Standards:S09 + Spec:S12: Web template import persists pending previewToken across retries", () => {
    it("replays the same previewToken after response timeout, rotates only on 410, and returns actual firstWorkoutDate", async () => {
      const createPreview = vi
        .fn()
        .mockResolvedValueOnce({
          previewToken: "tok_first_attempt_1234567890",
          startDate: "2026-12-21",
          calendar: [{ date: "2026-12-22" }],
        })
        .mockResolvedValueOnce({
          previewToken: "tok_after_410_9876543210",
          startDate: "2026-12-21",
          calendar: [{ date: "2026-12-22" }],
        })
        .mockResolvedValueOnce({
          previewToken: "tok_deliberate_second_import",
          startDate: "2026-12-21",
          calendar: [{ date: "2026-12-22" }],
        });

      const instantiate = vi
        .fn()
        .mockRejectedValueOnce(new Error("Network timeout"))
        .mockResolvedValueOnce({ plan: { id: "plan-1" }, reused: true })
        .mockRejectedValueOnce(Object.assign(new Error("Expired"), { status: 410 }))
        .mockResolvedValueOnce({ plan: { id: "plan-1" }, reused: false });

      const input = {
        slug: "first-5k",
        startDate: "2026-12-16",
        preferredWeekdays: [2, 4, 7],
        locale: "en",
        longRunWeekday: 7,
      };

      // Attempt 1 fails with timeout: preview created once, token persisted.
      await expect(
        executeIdempotentTemplateImport(input, { createPreview, instantiate }),
      ).rejects.toThrow("Network timeout");
      expect(createPreview).toHaveBeenCalledTimes(1);
      expect(instantiate).toHaveBeenLastCalledWith(
        "first-5k",
        "tok_first_attempt_1234567890",
      );

      // Retry replays the exact same previewToken without creating a second preview.
      const retried = await executeIdempotentTemplateImport(input, {
        createPreview,
        instantiate,
      });
      expect(createPreview).toHaveBeenCalledTimes(1);
      expect(instantiate).toHaveBeenCalledTimes(2);
      expect(instantiate).toHaveBeenLastCalledWith(
        "first-5k",
        "tok_first_attempt_1234567890",
      );
      expect(retried.firstWorkoutDate).toBe("2026-12-22");
      expect(retried.effectiveStartDate).toBe("2026-12-21");

      // After success, pending token was cleared so a deliberate new import creates a new token.
      // Simulate first instantiate returning 410 on a fresh stored token:
      const createPreview410 = vi
        .fn()
        .mockResolvedValueOnce({
          previewToken: "tok_stale_410",
          startDate: "2026-12-21",
          calendar: [{ date: "2026-12-22" }],
        })
        .mockResolvedValueOnce({
          previewToken: "tok_rotated_fresh",
          startDate: "2026-12-21",
          calendar: [{ date: "2026-12-22" }],
        });
      const instantiate410 = vi
        .fn()
        .mockRejectedValueOnce(new Error("Temporary 503"))
        .mockRejectedValueOnce(Object.assign(new Error("Gone"), { status: 410 }))
        .mockResolvedValueOnce({ plan: { id: "plan-1" }, reused: false });

      await expect(
        executeIdempotentTemplateImport(input, {
          createPreview: createPreview410,
          instantiate: instantiate410,
        }),
      ).rejects.toThrow("Temporary 503");

      const rotated = await executeIdempotentTemplateImport(input, {
        createPreview: createPreview410,
        instantiate: instantiate410,
      });
      expect(createPreview410).toHaveBeenCalledTimes(2);
      expect(instantiate410).toHaveBeenLastCalledWith(
        "first-5k",
        "tok_rotated_fresh",
      );
      expect(rotated.result?.plan.id).toBe("plan-1");
    });
  });

  describe("IM01 + Spec:S12: CalendarCreateWorkoutSheet attaches stable UUIDv4 idempotencyKey across retries", () => {
    it("reuses the same idempotencyKey on retry for identical payload and rotates when payload changes", async () => {
      createPlanWorkoutMock
        .mockRejectedValueOnce(new Error("Timeout"))
        .mockRejectedValueOnce(new Error("Still failing"))
        .mockResolvedValueOnce({ id: "wo-new" });

      const qc = new QueryClient();
      render(
        <QueryClientProvider client={qc}>
          <CalendarCreateWorkoutSheet
            open
            onOpenChange={vi.fn()}
            scheduledDate="2026-12-20"
            activePlanId="plan-1"
          />
        </QueryClientProvider>,
      );

      fireEvent.click(screen.getByText("save-same"));
      await waitFor(() => expect(createPlanWorkoutMock).toHaveBeenCalledTimes(1));

      fireEvent.click(screen.getByText("save-same"));
      await waitFor(() => expect(createPlanWorkoutMock).toHaveBeenCalledTimes(2));

      const key1 = createPlanWorkoutMock.mock.calls[0]?.[1]?.idempotencyKey;
      const key2 = createPlanWorkoutMock.mock.calls[1]?.[1]?.idempotencyKey;
      expect(key1).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      expect(key2).toBe(key1);

      fireEvent.click(screen.getByText("save-changed"));
      await waitFor(() => expect(createPlanWorkoutMock).toHaveBeenCalledTimes(3));
      const key3 = createPlanWorkoutMock.mock.calls[2]?.[1]?.idempotencyKey;
      expect(key3).not.toBe(key1);
    });
  });
});
