import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CoachPlanGeneration } from "@shared/coach-plan-generation";
import { CoachPlanGenerationCalendar } from "./coach-plan-generation-calendar";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("./use-coach-workout-previews", () => ({
  useCoachWorkoutPreviews: (draft: unknown) => draft,
}));
vi.mock("./coach-plan-draft-calendar-preview", () => ({
  CoachPlanDraftCalendarPreview: () => <div>Calendar</div>,
}));
beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const generation = {
  version: 1,
  assessmentId: "assessment",
  draft: { title: "Plan", periodWeeks: 44, workouts: [] },
  periodWeeks: 44,
  completedThroughWeek: 2,
  startDate: "2026-11-30",
  calendarTimeZone: "UTC",
} satisfies CoachPlanGeneration;

describe("generation calendar position", () => {
  it("automatically follows newly generated weeks and late chart layout growth", () => {
    let resized!: ResizeObserverCallback;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: ResizeObserverCallback) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const scrollTo = vi.spyOn(Element.prototype, "scrollTo");
    const { container, rerender } = render(
      <CoachPlanGenerationCalendar generation={generation} status="running" />,
    );
    const scroller = container.querySelector('[tabindex="0"]')!;
    Object.defineProperties(scroller, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 300 },
      scrollTop: { configurable: true, writable: true, value: 900 },
    });
    scrollTo.mockClear();
    rerender(
      <CoachPlanGenerationCalendar
        generation={{ ...generation, completedThroughWeek: 3 }}
        status="running"
      />,
    );
    expect(scrollTo).toHaveBeenCalledWith({ top: 1200, behavior: "smooth" });
    act(() => resized([], {} as ResizeObserver));
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: 1200,
      behavior: "smooth",
    });
  });
  it("lets the athlete browse earlier courses and resumes following at the bottom", () => {
    const scrollTo = vi.spyOn(Element.prototype, "scrollTo");
    const { container, rerender } = render(
      <CoachPlanGenerationCalendar generation={generation} status="running" />,
    );
    const scroller = container.querySelector('[tabindex="0"]')!;
    Object.defineProperties(scroller, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 300 },
      scrollTop: { configurable: true, writable: true, value: 300 },
    });
    fireEvent.wheel(scroller, { deltaY: -120 });
    scrollTo.mockClear();
    rerender(
      <CoachPlanGenerationCalendar
        generation={{ ...generation, completedThroughWeek: 3 }}
        status="running"
      />,
    );
    expect(scrollTo).not.toHaveBeenCalled();
    fireEvent.scroll(scroller, { target: { scrollTop: 900 } });
    rerender(
      <CoachPlanGenerationCalendar
        generation={{ ...generation, completedThroughWeek: 4 }}
        status="running"
      />,
    );
    expect(scrollTo).toHaveBeenCalledWith({ top: 1200, behavior: "smooth" });
  });
  it("stops following when the scrollbar moves up without a wheel or keyboard event", () => {
    const scrollTo = vi.spyOn(Element.prototype, "scrollTo");
    const { container, rerender } = render(
      <CoachPlanGenerationCalendar generation={generation} status="running" />,
    );
    const scroller = container.querySelector('[tabindex="0"]')!;
    Object.defineProperties(scroller, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 300 },
      scrollTop: { configurable: true, writable: true, value: 900 },
    });
    fireEvent.scroll(scroller);
    fireEvent.scroll(scroller, { target: { scrollTop: 300 } });
    scrollTo.mockClear();
    rerender(
      <CoachPlanGenerationCalendar
        generation={{ ...generation, completedThroughWeek: 3 }}
        status="running"
      />,
    );
    expect(scrollTo).not.toHaveBeenCalled();
  });
  it("keeps following paused after a small upward scroll near the bottom", () => {
    const scrollTo = vi.spyOn(Element.prototype, "scrollTo");
    const { container, rerender } = render(
      <CoachPlanGenerationCalendar generation={generation} status="running" />,
    );
    const scroller = container.querySelector('[tabindex="0"]')!;
    Object.defineProperties(scroller, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 300 },
      scrollTop: { configurable: true, writable: true, value: 900 },
    });
    fireEvent.scroll(scroller);
    fireEvent.wheel(scroller, { deltaY: -10 });
    fireEvent.scroll(scroller, { target: { scrollTop: 890 } });
    scrollTo.mockClear();
    rerender(
      <CoachPlanGenerationCalendar
        generation={{ ...generation, completedThroughWeek: 3 }}
        status="running"
      />,
    );
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

it("keeps automatic positioning without animated scrolling when reduced motion is requested", () => {
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
  const scrollTo = vi.spyOn(Element.prototype, "scrollTo");
  const { container, rerender } = render(
    <CoachPlanGenerationCalendar generation={generation} status="running" />,
  );
  const scroller = container.querySelector('[tabindex="0"]')!;
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    value: 1200,
  });
  scrollTo.mockClear();
  rerender(
    <CoachPlanGenerationCalendar
      generation={{ ...generation, completedThroughWeek: 3 }}
      status="running"
    />,
  );
  expect(scrollTo).toHaveBeenCalledWith({ top: 1200, behavior: "instant" });
});
