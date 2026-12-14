import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkoutTimeField } from "./workout-time-field";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("compact workout time field", () => {
  it("keeps duration changes local until confirmation and restores trigger focus on cancel", async () => {
    const onChange = vi.fn();
    render(
      <WorkoutTimeField
        value={4500}
        onChange={onChange}
        hours
        label="Duration"
      />,
    );
    const trigger = screen.getByRole("button", { name: "Duration" });
    expect(trigger).toHaveTextContent("01:15:00");
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("listbox", { name: "minute" }), {
      key: "ArrowDown",
    });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("combines hour, minute and second wheels into the original seconds unit", () => {
    const onChange = vi.fn();
    render(
      <WorkoutTimeField
        value={4500}
        onChange={onChange}
        hours
        label="Duration"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Duration" }));
    const seconds = screen.getByRole("listbox", { name: "second" });
    fireEvent.keyDown(seconds, { key: "ArrowDown" });
    expect(within(seconds).getByRole("option", { name: "01" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "pickerDone" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(4501);
  });

  it("preserves fractional pace seconds while changing minutes", () => {
    const onChange = vi.fn();
    render(
      <WorkoutTimeField value={270.5} onChange={onChange} label="Pace from" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pace from" }));
    expect(screen.queryByRole("listbox", { name: "hour" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("listbox", { name: "minute" }), {
      key: "ArrowDown",
    });
    fireEvent.click(screen.getByRole("button", { name: "pickerDone" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(330.5);
  });

  it("keeps read-only values disabled", () => {
    render(
      <WorkoutTimeField value={300} onChange={vi.fn()} disabled label="Pace" />,
    );
    expect(screen.getByRole("button", { name: "Pace" })).toBeDisabled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
