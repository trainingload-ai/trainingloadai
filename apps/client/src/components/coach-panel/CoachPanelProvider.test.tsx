import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CoachPanelProvider, useCoachPanel } from "./CoachPanelProvider";

const auth = vi.hoisted(() => ({ userId: "athlete-one" }));
vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: auth.userId } },
    isPending: false,
  }),
}));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/calendar" }));
const key = (id: string) => `trainingload-coach-side-panel-session-v1:${id}`;
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe("side-panel conversation persistence", () => {
  it("restores the selected conversation, preserves explicit new chats and separates accounts", () => {
    window.sessionStorage.setItem(key(auth.userId), "saved-session");
    const { result, rerender } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });
    expect(result.current.sid).toBe("saved-session");
    act(() => result.current.openWithPrompt({ prompt: "挪课" }));
    expect(result.current.entry?.firstMessage).toBeDefined();
    act(() => result.current.setSid("history-session"));
    expect(result.current.entry).toBeUndefined();
    expect(window.sessionStorage.getItem(key(auth.userId))).toBe(
      "history-session",
    );
    act(() => result.current.openNewChat());
    const newSid = result.current.sid;
    expect(newSid).not.toBe("history-session");
    expect(window.sessionStorage.getItem(key(auth.userId))).toBe(newSid);
    auth.userId = "athlete-two";
    rerender();
    expect(result.current.sid).not.toBe(newSid);
    auth.userId = "athlete-one";
    rerender();
    expect(result.current.sid).toBe(newSid);
  });

  it("allows conversation navigation when browser storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("restricted");
    });
    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });
    act(() => result.current.setSid("restricted-session"));
    expect(result.current.sid).toBe("restricted-session");
  });
});
