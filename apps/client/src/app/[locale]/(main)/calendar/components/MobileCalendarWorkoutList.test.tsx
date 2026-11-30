import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PlanWorkout } from "@/api/plans";
import { MobileCalendarWorkoutList } from "./MobileCalendarWorkoutList";
import type { CalendarProposalMark } from "./calendar-move-model";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));
vi.mock("./CalendarWorkoutPreview", () => ({
  CalendarWorkoutPreview: ({ title, caption }: any) => (
    <>
      <span data-calendar-workout-title>{title}</span>
      <span>{caption}</span>
    </>
  ),
}));
const workout = (id: string, date = "2099-12-01") =>
  ({
    id,
    revision: 3,
    name: id,
    scheduledDate: date,
    status: "PLANNED",
    sportType: "RUN",
    structure: {
      kind: "FREEFORM",
      version: 1,
      text: "Easy run",
      durationSeconds: 1800,
    },
    summary: { kind: "FREEFORM", durationSeconds: 1800, hardSession: false },
    links: [],
  }) as unknown as PlanWorkout;

it("distinguishes deletion, skipping and postponement and undoes the selected change", () => {
  const beforeDelete = workout("original:delete"),
    beforeSkip = workout("original:skip"),
    beforeDelay = workout("original:delay"),
    afterDelay = workout("delay", "2099-12-02");
  const undo = vi.fn();
  const marks = new Map<string, CalendarProposalMark>([
    [beforeDelete.id, { side: "before", number: 1, action: "delete" }],
    [beforeSkip.id, { side: "before", number: 2, action: "skip" }],
    [beforeDelay.id, { side: "before", number: 3, action: "postpone" }],
    [afterDelay.id, { side: "after", number: 3, action: "postpone" }],
  ]);
  const { container } = render(
    <MobileCalendarWorkoutList
      selectedDate="2099-12-01"
      workoutsByDate={{
        "2099-12-01": [beforeDelete, beforeSkip, beforeDelay],
        "2099-12-02": [afterDelay],
      }}
      marks={marks}
      onSelect={vi.fn()}
      actions={{ disabled: false, undo }}
    />,
  );
  expect(screen.getByText(/pendingDelete/)).toBeVisible();
  expect(screen.getByText(/pendingSkip/)).toBeVisible();
  expect(screen.getByText(/postponeBefore/)).toBeVisible();
  expect(screen.getByText(/postponeAfter/)).toBeVisible();
  const deleted = container.querySelector('[data-calendar-action="delete"]')!;
  fireEvent.click(
    within(deleted as HTMLElement).getByRole("button", {
      name: "workingDraft.undo",
    }),
  );
  expect(undo).toHaveBeenCalledWith(beforeDelete);
  expect(
    screen.getAllByRole("button", { name: "workingDraft.undo" }),
  ).toHaveLength(3);
});

it("opens course details without an additional compact card menu", () => {
  const course = workout("Swim"),
    select = vi.fn();
  render(
    <MobileCalendarWorkoutList
      selectedDate="2099-12-01"
      workoutsByDate={{ "2099-12-01": [course] }}
      onSelect={select}
      actions={{ disabled: false }}
    />,
  );
  expect(screen.queryByRole("button", { name: /moreActions/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Swim/ }));
  expect(select).toHaveBeenCalledWith(course);
});
