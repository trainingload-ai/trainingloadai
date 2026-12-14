// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../packages/messages/client-core/en.json";
import { useStore } from "@/lib/store";
import {
  StrengthLogValueSheet,
  type StrengthLogValueDraft,
} from "./strength-log-value-sheet";

const strengthMessages = {
  LogStrengthActivityDialog: enMessages.LogStrengthActivityDialog,
  SharedUI: enMessages.SharedUI,
};

function Harness({
  draft,
  onConfirm = vi.fn(),
  allowClear,
}: {
  draft: StrengthLogValueDraft;
  onConfirm?: (value: number) => void;
  allowClear?: boolean;
}) {
  const [current, setCurrent] = useState(draft);
  return (
    <NextIntlClientProvider locale="en" messages={strengthMessages}>
      <output aria-label="Selected value">{current.value}</output>
      <StrengthLogValueSheet
        draft={current}
        allowClear={allowClear}
        mobile={false}
        onChange={(value) => setCurrent({ ...current, value })}
        onConfirm={() => onConfirm(current.value)}
        onClose={vi.fn()}
        onRestoreFocus={vi.fn()}
      />
    </NextIntlClientProvider>
  );
}

describe("strength logging wheel selection", () => {
  beforeEach(() => {
    useStore.setState({ timeFormat: "24h" });
    Object.defineProperty(HTMLElement.prototype, "onscrollsnapchange", {
      configurable: true,
      value: null,
    });
    vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(function (
      this: HTMLElement,
      options: ScrollToOptions | number,
    ) {
      if (typeof options === "object") this.scrollTop = options.top ?? 0;
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLElement.prototype, "onscrollsnapchange");
  });

  it("edits endurance hours, minutes and seconds without changing the other columns", () => {
    const confirm = vi.fn();
    render(
      <Harness
        draft={{ kind: "durationSeconds", value: 11107 }}
        onConfirm={confirm}
      />,
    );
    const columns = screen.getAllByRole("listbox");
    expect(columns).toHaveLength(3);
    fireEvent.click(within(columns[0]).getByRole("option", { name: "4 hr" }));
    fireEvent.click(within(columns[1]).getByRole("option", { name: "10 min" }));
    fireEvent.click(within(columns[2]).getByRole("option", { name: "30 sec" }));
    expect(screen.getByLabelText("Selected value")).toHaveTextContent("15030");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(confirm).toHaveBeenCalledWith(15030);
  });

  it(
    "selects swim distances at meter precision beyond 1000m",
    () => {
      render(<Harness draft={{ kind: "distance", value: 0.025 }} />);
      let columns = screen.getAllByRole("listbox");
      fireEvent.click(within(columns[1]).getByText("75 m"));
      expect(screen.getByLabelText("Selected value")).toHaveTextContent(
        "0.075",
      );
      fireEvent.click(within(columns[0]).getByText("1 km"));
      columns = screen.getAllByRole("listbox");
      fireEvent.click(within(columns[1]).getByText("500 m"));
      expect(screen.getByLabelText("Selected value")).toHaveTextContent("1.5");
    },
    15_000,
  );

  it("preserves imported fractional pace seconds on opening and confirmation", () => {
    const confirm = vi.fn();
    render(<Harness draft={{ kind: "seconds", value: 330.5 }} onConfirm={confirm} />);
    const seconds = screen.getAllByRole("listbox")[1];
    expect(within(seconds).getByRole("option", { name: "30.5 sec" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(confirm).toHaveBeenCalledWith(330.5);
  });

  it("retains the opening fractional RPE so selecting 8 cannot snap to 9", () => {
    const confirm = vi.fn();
    render(<Harness draft={{ kind: "rpe", value: 7.5 }} onConfirm={confirm} />);
    const column = screen.getByRole("listbox");
    fireEvent.click(within(column).getByRole("option", { name: "8" }));
    expect(
      within(column).getByRole("option", { name: "7.5" }),
    ).toBeInTheDocument();
    const eight = within(column).getByRole("option", {
      name: "8",
    });
    fireEvent(
      column,
      Object.assign(new Event("scrollsnapchange"), { snapTargetBlock: eight }),
    );
    expect(eight).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(confirm).toHaveBeenCalledWith(8);
  });

  it("ignores a stale opening snap event before the restored minute position", () => {
    render(<Harness draft={{ kind: "duration", value: 5 }} />);
    const minutes = screen.getAllByRole("listbox")[1];
    fireEvent(
      minutes,
      Object.assign(new Event("scrollsnapchange"), {
        snapTargetBlock: within(minutes).getByRole("option", { name: "0 min" }),
      }),
    );
    expect(
      within(minutes).getByRole("option", { name: "5 min" }),
    ).toHaveAttribute("aria-selected", "true");
  });
  it("allows optional course duration to clear without changing required logging duration", () => {
    const { rerender } = render(
      <Harness draft={{ kind: "duration", value: 5 }} />,
    );
    expect(
      screen.queryByRole("button", { name: "Clear" }),
    ).not.toBeInTheDocument();
    rerender(<Harness draft={{ kind: "duration", value: 5 }} allowClear />);
    expect(screen.getByRole("button", { name: "Clear" })).toBeInTheDocument();
  });

  it("recenters minutes when changing hours clamps duration to 24 hours", () => {
    render(<Harness draft={{ kind: "duration", value: 23 * 60 + 45 }} />);
    const [hours, minutes] = screen.getAllByRole("listbox");
    expect(minutes.scrollTop).toBe(45 * 44);
    fireEvent.click(within(hours).getByRole("option", { name: "24 hr" }));
    expect(
      within(minutes).getByRole("option", { name: "0 min" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(minutes.scrollTop).toBe(0);
  });

  it("recenters a rejected minute change when already at the 24-hour limit", () => {
    render(<Harness draft={{ kind: "duration", value: 1440 }} />);
    const minutes = screen.getAllByRole("listbox")[1];
    fireEvent.click(within(minutes).getByRole("option", { name: "45 min" }));
    expect(minutes.scrollTop).toBe(0);
    expect(
      within(minutes).getByRole("option", { name: "0 min" }),
    ).toHaveAttribute("aria-selected", "true");
  });

  it(
    "commits a centered scroll selection through the observer fallback",
    () => {
      Reflect.deleteProperty(HTMLElement.prototype, "onscrollsnapchange");
      let notify: IntersectionObserverCallback = () => {};
      const thresholds: number[][] = [];
      vi.stubGlobal(
        "IntersectionObserver",
        class {
          constructor(
            callback: IntersectionObserverCallback,
            options: IntersectionObserverInit,
          ) {
            notify = callback;
            thresholds.push(options.threshold as number[]);
          }
          observe() {}
          disconnect() {}
        },
      );
      render(<Harness draft={{ kind: "reps", value: 10 }} />);
      const column = screen.getByRole("listbox");
      const eleven = within(column).getByText("11").closest('[role="option"]')!;
      // The first threshold is crossed before the option settles; only the full intersection commits it.
      column.scrollTop = 11 * 44 - 20;
      fireEvent.scroll(column);
      act(() =>
        notify(
          [
            {
              target: eleven,
              intersectionRatio: 0.55,
            } as unknown as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver,
        ),
      );
      expect(eleven).toHaveAttribute("aria-selected", "false");
      expect(thresholds[0]).toContain(1);
      column.scrollTop = 11 * 44;
      fireEvent.scroll(column);
      act(() =>
        notify(
          [
            {
              target: eleven,
              intersectionRatio: 1,
            } as unknown as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver,
        ),
      );
      expect(eleven).toHaveAttribute("aria-selected", "true");
      vi.unstubAllGlobals();
    },
    15_000,
  );

  it("uses the configured 12-hour clock and commits the correct 24-hour value", () => {
    useStore.setState({ timeFormat: "12h" });
    const confirm = vi.fn();
    render(
      <Harness
        draft={{ kind: "time", value: 13 * 60 + 15 }}
        onConfirm={confirm}
      />,
    );
    const [hours, minutes, period] = screen.getAllByRole("listbox");
    expect(within(hours).getByRole("option", { name: "01" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(minutes).getByRole("option", { name: "15" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.click(within(period).getByRole("option", { name: "AM" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(confirm).toHaveBeenCalledWith(75);
  });

  it(
    "keeps keyboard selection and the accessible active option in sync",
    () => {
      render(<Harness draft={{ kind: "reps", value: 10 }} />);
      const column = screen.getByRole("listbox");
      fireEvent.keyDown(column, { key: "ArrowDown" });
      const eleven = within(column).getByText("11").closest('[role="option"]')!;
      expect(eleven).toHaveAttribute("aria-selected", "true");
      expect(column).toHaveAttribute("aria-activedescendant", eleven.id);
    },
    15_000,
  );
});
