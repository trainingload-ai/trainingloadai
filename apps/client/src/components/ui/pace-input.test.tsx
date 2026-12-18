import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PaceInput } from "./pace-input";

afterEach(cleanup);

describe("PaceInput", () => {
  it("gives minute and second triggers sufficient width to display two-digit values without truncation", () => {
    render(<PaceInput size="sm" value={12 * 60 + 59} onChange={vi.fn()} />);

    const triggers = screen.getAllByRole("combobox");
    expect(triggers).toHaveLength(2);
    expect(triggers[0].textContent).toContain("12");
    expect(triggers[1].textContent).toContain("59");

    for (const trigger of triggers) {
      expect(trigger).toHaveClass(
        "w-20",
        "min-w-[80px]",
        "shrink-0",
        "tabular-nums",
        "whitespace-nowrap",
      );
      expect(trigger).not.toHaveClass("w-16");
    }
  });
});
