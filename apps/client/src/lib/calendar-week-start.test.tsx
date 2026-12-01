import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { getUserSettings, updateUserSetting } from "@/api/settings";
import { useStore } from "./store";
import {
  saveCalendarWeekStart,
  useCalendarWeekStartPreference,
} from "./calendar-week-start";

vi.mock("@/api/settings", () => ({
  getUserSettings: vi.fn(),
  updateUserSetting: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  saveCalendarWeekStart("monday");
  localStorage.clear();
  vi.resetAllMocks();
});

it("loads the account preference over an older browser preference", async () => {
  saveCalendarWeekStart("sunday");
  vi.mocked(getUserSettings).mockResolvedValue({
    CALENDAR_WEEK_START: "monday",
  });
  const { result } = renderHook(() => useCalendarWeekStartPreference());
  await act(() => useStore.getState().loadSettings());
  expect(result.current).toBe("monday");
  expect(updateUserSetting).not.toHaveBeenCalled();
});

it("ignores a stale settings read that completes after a successful week-start save", async () => {
  let finish!: (value: { CALENDAR_WEEK_START: "monday" }) => void;
  vi.mocked(getUserSettings).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { result } = renderHook(() => useCalendarWeekStartPreference());
  const loading = useStore.getState().loadSettings();
  await act(() =>
    useStore.getState().updateSetting("calendar_week_start", "sunday"),
  );
  await act(async () => {
    finish({ CALENDAR_WEEK_START: "monday" });
    await loading;
  });
  expect(result.current).toBe("sunday");
});

it("copies an existing Sunday browser preference to the account on upgrade", async () => {
  saveCalendarWeekStart("sunday");
  vi.mocked(getUserSettings).mockResolvedValue({});
  await useStore.getState().loadSettings();
  expect(updateUserSetting).toHaveBeenCalledExactlyOnceWith(
    "calendar_week_start",
    "sunday",
    { onlyIfUnset: true },
  );
});

it("keeps a newer account setting when legacy migration loses a race", async () => {
  saveCalendarWeekStart("sunday");
  vi.mocked(getUserSettings)
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ CALENDAR_WEEK_START: "monday" });
  const { result } = renderHook(() => useCalendarWeekStartPreference());
  await act(() => useStore.getState().loadSettings());
  expect(result.current).toBe("monday");
  expect(updateUserSetting).toHaveBeenCalledWith(
    "calendar_week_start",
    "sunday",
    { onlyIfUnset: true },
  );
});

it("updates open calendars only after the account setting is saved", async () => {
  const { result } = renderHook(() => useCalendarWeekStartPreference());
  let finish!: () => void;
  vi.mocked(updateUserSetting).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const pending = useStore
    .getState()
    .updateSetting("calendar_week_start", "sunday");
  expect(result.current).toBe("monday");
  await act(async () => {
    finish();
    await pending;
  });
  expect(result.current).toBe("sunday");
});

it("retains the current week start if saving fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(updateUserSetting).mockRejectedValue(new Error("offline"));
  const { result } = renderHook(() => useCalendarWeekStartPreference());
  await expect(
    useStore.getState().updateSetting("calendar_week_start", "sunday"),
  ).rejects.toThrow("offline");
  expect(result.current).toBe("monday");
});

it("uses the saved account preference without blocking Coach when browser storage is unavailable", async () => {
  vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw new DOMException("Storage blocked", "SecurityError");
  });
  vi.mocked(getUserSettings).mockResolvedValue({
    CALENDAR_WEEK_START: "sunday",
  });
  const { result } = renderHook(() => useCalendarWeekStartPreference());
  await act(async () => {
    await expect(
      useStore.getState().loadSettings({ throwOnError: true }),
    ).resolves.toBeUndefined();
  });
  expect(result.current).toBe("sunday");
});
