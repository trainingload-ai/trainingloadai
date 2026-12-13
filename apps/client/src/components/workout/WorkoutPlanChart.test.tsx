import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderWorkoutPlanTooltipDom } from "./WorkoutPlanChart";

describe("WorkoutPlanChart pure-DOM tooltip (Item 231 B2)", () => {
  it("does not import react-dom/server in client bundle", () => {
    const source = readFileSync(
      resolve(__dirname, "WorkoutPlanChart.tsx"),
      "utf8",
    );
    expect(source).not.toContain("react-dom/server");
    expect(source).not.toContain("renderToStaticMarkup");
  });

  it("renders rows with color swatches and escapes untrusted text without parsing HTML", () => {
    const container = document.createElement("div");
    const maliciousLabel = '<script>alert("xss")</script>Target';
    const maliciousValue = '<svg onload="alert(1)">4:15/km</svg>';

    renderWorkoutPlanTooltipDom(container, "Time 12:30", [
      { color: "rgb(34, 197, 94)", label: maliciousLabel, text: maliciousValue },
      { color: "rgb(59, 130, 246)", label: "IF", text: "0.88" },
    ]);

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
    expect(container.textContent).toContain("Time 12:30");
    expect(container.textContent).toContain(maliciousLabel);
    expect(container.textContent).toContain(maliciousValue);
    expect(container.textContent).toContain("0.88");

    const swatches = container.querySelectorAll<HTMLDivElement>(
      ".h-2.w-2.shrink-0.rounded-micro",
    );
    expect(swatches).toHaveLength(2);
    expect(swatches[0]?.style.backgroundColor).toBe("rgb(34, 197, 94)");
  });
});
