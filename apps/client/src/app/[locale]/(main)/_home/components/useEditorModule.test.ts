import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useEditorModule } from "./useEditorModule";

it("ignores a cancelled editor load and reuses the next successful load", async () => {
  let finish!: (value: string) => void;
  const load = vi.fn(() => new Promise<string>((resolve) => { finish = resolve; }));
  const { result, rerender } = renderHook(
    (enabled) => useEditorModule(enabled, load),
    { initialProps: false },
  );
  expect(load).not.toHaveBeenCalled();
  rerender(true);
  const firstLoad = finish;
  rerender(false);
  rerender(true);
  await act(async () => firstLoad("cancelled"));
  expect(result.current).toBeUndefined();
  await act(async () => finish("current"));
  expect(result.current).toBe("current");
  rerender(false);
  rerender(true);
  expect(result.current).toBe("current");
  expect(load).toHaveBeenCalledTimes(2);
});
