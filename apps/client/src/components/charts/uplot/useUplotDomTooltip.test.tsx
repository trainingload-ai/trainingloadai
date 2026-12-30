import { render, renderHook } from "@testing-library/react";
import type uPlot from "uplot";
import { afterEach, expect, it, vi } from "vitest";
import { useUplotDomTooltip } from "./useUplotDomTooltip";

afterEach(() => {
  vi.useRealTimers();
});

it("measures the visible tooltip on first contact and after leaving the chart", () => {
  vi.useFakeTimers();
  const wrapper = document.createElement("div");
  wrapper.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
  const { result } = renderHook(() =>
    useUplotDomTooltip({
      wrapperRef: { current: wrapper },
      throttleMs: 0,
      render: ({ contentEl }) => {
        contentEl.textContent = "4:25 /km";
      },
    }),
  );
  const { plugin, tooltip } = result.current;
  const { container } = render(tooltip);
  const root = container.firstElementChild as HTMLDivElement;
  const content = root.firstElementChild as HTMLDivElement;
  const measure = vi.fn(() =>
    root.style.display === "none" ? new DOMRect() : new DOMRect(0, 0, 120, 56),
  );
  content.getBoundingClientRect = measure;
  const chart = {
    over: wrapper,
    cursor: { idx: 0, left: 295, top: 195 },
  } as unknown as uPlot;
  const dispatch = (event: "init" | "setCursor" | "destroy") => {
    const listeners = plugin.hooks[event];
    for (const fn of Array.isArray(listeners) ? listeners : [listeners]) {
      fn?.(chart, { width: 300, height: 200, series: [{}, {}] }, [[], []]);
    }
    vi.advanceTimersByTime(20);
  };

  dispatch("init");
  dispatch("setCursor");
  expect(root.style.transform).toBe("translate3d(163px, 127px, 0)");
  chart.cursor.left = 5;
  chart.cursor.top = 5;
  dispatch("setCursor");
  expect(root.style.transform).toBe("translate3d(17px, 17px, 0)");
  expect(measure).toHaveBeenCalledTimes(1);
  wrapper.dispatchEvent(new Event("mouseleave"));
  expect(root.style.display).toBe("none");
  chart.cursor.left = 295;
  dispatch("setCursor");
  expect(root.style.transform).toBe("translate3d(163px, 17px, 0)");
  expect(measure).toHaveBeenCalledTimes(2);
  dispatch("destroy");
});
