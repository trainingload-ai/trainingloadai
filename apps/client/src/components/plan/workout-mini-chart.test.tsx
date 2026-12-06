import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkoutMiniChart } from "./mobile-plan-workout-row";

describe("workout chart content", () => {
  it("does not turn a strength prescription into a fallback endurance chart", () => {
    render(<WorkoutMiniChart workout={{ sportType: "STRENGTH", text: "duration 5m exercise Squat", structure: { kind: "STRENGTH", version: 1, durationSeconds: 300, exercises: [] } }} />);
    expect(screen.queryByTestId("workout-mini-chart")).not.toBeInTheDocument();
  });
  it("keeps the actual endurance structure chart", () => {
    render(<WorkoutMiniChart workout={{ sportType: "RUN", structure: { kind: "ENDURANCE", version: 1, blocks: [{ type: "work", steps: [{ duration: 1800, stepKind: "WORK" }] }] } }} />);
    expect(screen.getByTestId("workout-mini-chart")).toBeInTheDocument();
  });
});
