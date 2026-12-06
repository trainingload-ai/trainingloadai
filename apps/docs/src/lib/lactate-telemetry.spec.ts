import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("./tool-analytics", () => ({ trackToolEvent: mocks.track }));
import {
  createLactateAttempt,
  editedLactateOrigin,
  safeLactateProperties,
  trackLactateEvent,
} from "./lactate-telemetry";

afterEach(() => vi.clearAllMocks());
describe("lactate telemetry boundaries", () => {
  it("strips input values, filenames, free text and unknown enum values", () => {
    const safe = safeLactateProperties({
      input_origin: "user",
      sport: "cycling",
      lactate: 9.87654321,
      filename: "private-athlete.csv",
      reason_code: "private text",
      duration_ms: 35.1,
      engine_version: "untrusted",
    });
    expect(safe).toEqual({
      engine_version: "1.0.0",
      input_origin: "user",
      sport: "cycling",
      duration_ms: 35,
    });
    trackLactateEvent("tool_completed", {
      status: "partial",
      input_origin: "example_edited",
    });
    expect(mocks.track).toHaveBeenCalledWith(
      "tool_completed",
      "lactate_curve_calculator",
      expect.objectContaining({ input_origin: "example_edited" }),
    );
  });
  it("keeps edited examples separate and admits only one attempt terminal", () => {
    expect(editedLactateOrigin("example")).toBe("example_edited");
    expect(editedLactateOrigin("example_edited")).toBe("example_edited");
    const attempt = createLactateAttempt();
    expect(attempt.start()).toBe(true);
    expect(attempt.start()).toBe(false);
    expect(attempt.finish()).toBe(true);
    expect(attempt.finish()).toBe(false);
    expect(attempt.start()).toBe(true);
  });
});
