import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOBILE_MEDIA_QUERY } from "@/hooks/use-mobile";
import {
  getCoachSidSnapshot,
  resetCoachSidStoreForTests,
  writeCoachSid,
} from "@/app/[locale]/(main)/ai-coach/coach-sid-store";
import {
  CoachPanelProvider,
  resetCoachPanelStoreForTests,
  useCoachPanel,
} from "./CoachPanelProvider";
import { COACH_MOBILE_MEDIA_QUERY } from "./coach-viewport";

const auth = vi.hoisted(() => ({ userId: "athlete-one" }));
const nav = vi.hoisted(() => ({
  pathname: "/calendar",
  push: vi.fn(),
}));
vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: auth.userId } },
    isPending: false,
  }),
}));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push }),
}));

const originalMatchMedia = window.matchMedia;
function mockViewport(mobile: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: mobile && query === COACH_MOBILE_MEDIA_QUERY,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

const key = (id: string) => `trainingload-coach-side-panel-session-v1:${id}`;

beforeEach(() => {
  auth.userId = "athlete-one";
  nav.pathname = "/calendar";
  nav.push.mockReset();
  mockViewport(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
  resetCoachPanelStoreForTests();
  resetCoachSidStoreForTests();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("side-panel conversation persistence", () => {
  it("keeps the coach mobile breakpoint aligned with the global mobile nav breakpoint", () => {
    expect(COACH_MOBILE_MEDIA_QUERY).toBe(MOBILE_MEDIA_QUERY);
    expect(COACH_MOBILE_MEDIA_QUERY).toBe("(max-width: 767px)");
  });

  it("restores the selected conversation, preserves explicit new chats and separates accounts", () => {
    window.sessionStorage.setItem(key(auth.userId), "saved-session");
    const { result, rerender } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });
    expect(result.current.sid).toBe("saved-session");
    act(() => result.current.openWithPrompt({ prompt: "挪课" }));
    expect(result.current.entry?.firstMessage).toBeDefined();
    expect(nav.push).not.toHaveBeenCalled();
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

  it("opens the side panel on desktop with today suggestion context, sessionId, and openReason", () => {
    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });
    act(() =>
      result.current.openWithPrompt({
        prompt: "Review today's advice",
        intent: "today-suggestion",
        sessionId: "fact-guidance-session-1",
        resumeExisting: false,
        todaySuggestionId: "suggestion-token-1",
        openReason: "today_suggestion",
      }),
    );

    expect(result.current.open).toBe(true);
    expect(result.current.visible).toBe(true);
    expect(result.current.sid).toBe("fact-guidance-session-1");
    expect(result.current.pendingRouteHandoff).toBeUndefined();
    expect(nav.push).not.toHaveBeenCalled();
    expect(result.current.entry).toMatchObject({
      intent: "today-suggestion",
      resumeExisting: false,
      branchContext: { openReason: "today_suggestion" },
      firstMessage: {
        role: "user",
        parts: [
          { type: "text", text: "Review today's advice" },
          {
            type: "data-coach-user-tool-result",
            data: {
              toolUseId: "client:today_suggestion_context",
              content: {
                kind: "today_suggestion_context",
                version: 2,
                suggestionId: "suggestion-token-1",
              },
            },
          },
        ],
      },
    });
  });

  it("routes mobile openWithPrompt to /ai-coach without opening the side panel and preserves full context", () => {
    mockViewport(true);
    nav.pathname = "/";
    writeCoachSid("stale-coach-session");

    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });
    act(() =>
      result.current.openWithPrompt({
        prompt: "Review today's advice",
        intent: "today-suggestion",
        sessionId: "fact-guidance-session-1",
        resumeExisting: false,
        todaySuggestionId: "suggestion-token-1",
        openReason: "today_suggestion",
        branchContext: { planId: "plan-1" },
      }),
    );

    expect(result.current.open).toBe(false);
    expect(result.current.visible).toBe(false);
    expect(result.current.entry).toBeUndefined();
    expect(
      window.localStorage.getItem("trainingload-coach-side-panel-open-v1"),
    ).not.toBe("1");
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith("/ai-coach");
    expect(getCoachSidSnapshot()).toBe("fact-guidance-session-1");
    expect(result.current.pendingRouteHandoff).toMatchObject({
      sid: "fact-guidance-session-1",
      entry: {
        intent: "today-suggestion",
        resumeExisting: false,
        branchContext: { planId: "plan-1", openReason: "today_suggestion" },
        firstMessage: {
          role: "user",
          parts: [
            { type: "text", text: "Review today's advice" },
            {
              type: "data-coach-user-tool-result",
              data: {
                toolUseId: "client:today_suggestion_context",
                content: {
                  kind: "today_suggestion_context",
                  version: 2,
                  suggestionId: "suggestion-token-1",
                },
              },
            },
          ],
        },
      },
    });

    // Clearing with an unrelated key does not clear the queued handoff.
    act(() => result.current.clearPendingRouteHandoff("wrong-key"));
    expect(result.current.pendingRouteHandoff).toBeDefined();

    // Clearing with the matching key consumes the handoff.
    const handoffKey = result.current.pendingRouteHandoff?.entry.key;
    act(() => result.current.clearPendingRouteHandoff(handoffKey));
    expect(result.current.pendingRouteHandoff).toBeUndefined();
  });

  it("clears stale coach sid and starts a fresh /ai-coach handoff on mobile when no sessionId is provided", () => {
    mockViewport(true);
    nav.pathname = "/calendar";
    writeCoachSid("old-chat-sid");

    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });
    act(() => result.current.setOpen(true));
    expect(result.current.open).toBe(true);

    act(() =>
      result.current.openWithPrompt({
        prompt: "请帮我调整今天的训练课",
      }),
    );

    expect(result.current.open).toBe(false);
    expect(result.current.visible).toBe(false);
    expect(getCoachSidSnapshot()).toBe("");
    expect(nav.push).toHaveBeenCalledWith("/ai-coach");
    expect(result.current.pendingRouteHandoff?.sid).toBeUndefined();
    expect(result.current.pendingRouteHandoff?.entry.firstMessage.parts).toEqual(
      [{ type: "text", text: "请帮我调整今天的训练课" }],
    );
  });

  it("queues handoff without pushing a duplicate route when already on /ai-coach on mobile", () => {
    mockViewport(true);
    nav.pathname = "/ai-coach";
    writeCoachSid("active-mobile-session");

    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });
    act(() =>
      result.current.openWithPrompt({
        prompt: "分析今天的心率漂移",
      }),
    );

    expect(result.current.open).toBe(false);
    expect(nav.push).not.toHaveBeenCalled();
    expect(getCoachSidSnapshot()).toBe("active-mobile-session");
    expect(result.current.pendingRouteHandoff?.entry.firstMessage.parts).toEqual(
      [{ type: "text", text: "分析今天的心率漂移" }],
    );
  });

  it("clears prior contextual entry when closing and reopening via the global toggle button", () => {
    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });

    act(() =>
      result.current.openWithPrompt({
        prompt: "Review today's advice",
        intent: "today-suggestion",
        sessionId: "fact-guidance-session-1",
        todaySuggestionId: "suggestion-token-1",
        openReason: "today_suggestion",
      }),
    );
    expect(result.current.open).toBe(true);
    expect(result.current.sid).toBe("fact-guidance-session-1");
    expect(result.current.entry?.intent).toBe("today-suggestion");

    // Closing the side panel clears any remaining entry while preserving the session.
    act(() => result.current.setOpen(false));
    expect(result.current.open).toBe(false);
    expect(result.current.entry).toBeUndefined();
    expect(result.current.sid).toBe("fact-guidance-session-1");

    // Clicking the global top-right toggle opens the panel cleanly with no entry to auto-send.
    act(() => result.current.toggle());
    expect(result.current.open).toBe(true);
    expect(result.current.entry).toBeUndefined();
    expect(result.current.sid).toBe("fact-guidance-session-1");
  });

  it("clears matching entry via clearEntry and ignores mismatched keys", () => {
    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });

    act(() =>
      result.current.openWithPrompt({
        prompt: "Review today's advice",
        intent: "today-suggestion",
        sessionId: "fact-guidance-session-2",
        openReason: "today_suggestion",
      }),
    );
    const entryKey = result.current.entry?.key;
    expect(entryKey).toBeDefined();

    act(() => result.current.clearEntry("unrelated-key"));
    expect(result.current.entry?.key).toBe(entryKey);

    act(() => result.current.clearEntry(entryKey));
    expect(result.current.entry).toBeUndefined();

    // Direct setOpen(true) also clears any stale entry.
    act(() =>
      result.current.openWithPrompt({
        prompt: "Another entry",
        sessionId: "fact-guidance-session-2",
      }),
    );
    expect(result.current.entry).toBeDefined();
    act(() => result.current.setOpen(true));
    expect(result.current.entry).toBeUndefined();
  });

  it("resets sid, entry, and sessionStorage when the currently open side-panel session is deleted", () => {
    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });

    act(() =>
      result.current.openWithPrompt({
        prompt: "今天没安排训练",
        intent: "today-suggestion",
        sessionId: "fact-guidance-1",
        resumeExisting: false,
      }),
    );
    expect(result.current.open).toBe(true);
    expect(result.current.sid).toBe("fact-guidance-1");
    expect(window.sessionStorage.getItem(key(auth.userId))).toBe(
      "fact-guidance-1",
    );

    act(() => result.current.handleSessionDeleted("fact-guidance-1"));

    expect(result.current.open).toBe(true);
    expect(result.current.visible).toBe(true);
    expect(result.current.sid).not.toBe("fact-guidance-1");
    expect(result.current.entry).toBeUndefined();
    expect(window.sessionStorage.getItem(key(auth.userId))).toBe(
      result.current.sid,
    );
  });

  it("resets sid and sessionStorage even when the side panel is closed so reopening never shows a deleted session", () => {
    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });

    act(() => result.current.setSid("sid-closed-1"));
    expect(result.current.open).toBe(false);
    expect(result.current.sid).toBe("sid-closed-1");
    expect(window.sessionStorage.getItem(key(auth.userId))).toBe("sid-closed-1");

    act(() => result.current.handleSessionDeleted("sid-closed-1"));

    const resetSid = result.current.sid;
    expect(result.current.open).toBe(false);
    expect(resetSid).not.toBe("sid-closed-1");
    expect(window.sessionStorage.getItem(key(auth.userId))).toBe(resetSid);

    act(() => result.current.toggle());
    expect(result.current.open).toBe(true);
    expect(result.current.sid).toBe(resetSid);
  });

  it("does not disturb the current side-panel session when deleting an unrelated session", () => {
    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });

    act(() =>
      result.current.openWithPrompt({
        prompt: "Keep this chat",
        sessionId: "sid-keep-1",
      }),
    );
    const originalEntryKey = result.current.entry?.key;

    act(() => result.current.handleSessionDeleted("sid-other-2"));

    expect(result.current.open).toBe(true);
    expect(result.current.sid).toBe("sid-keep-1");
    expect(result.current.entry?.key).toBe(originalEntryKey);
    expect(window.sessionStorage.getItem(key(auth.userId))).toBe("sid-keep-1");
  });

  it("clears matching pendingRouteHandoff and bumps runtimeRevision when reopening same sid with resumeExisting: false", () => {
    mockViewport(true);
    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });

    act(() =>
      result.current.openWithPrompt({
        prompt: "Mobile guidance",
        sessionId: "fact-guidance-mobile",
      }),
    );
    expect(result.current.pendingRouteHandoff?.sid).toBe("fact-guidance-mobile");

    act(() => result.current.handleSessionDeleted("fact-guidance-mobile"));
    expect(result.current.pendingRouteHandoff).toBeUndefined();

    mockViewport(false);
    act(() => result.current.setSid("fact-guidance-repeat"));
    const beforeRevision = result.current.runtimeRevision;
    act(() =>
      result.current.openWithPrompt({
        prompt: "Fresh guidance after external delete",
        sessionId: "fact-guidance-repeat",
        resumeExisting: false,
      }),
    );
    expect(result.current.sid).toBe("fact-guidance-repeat");
    expect(result.current.runtimeRevision).toBe(beforeRevision + 1);
  });

  it("keeps SSR server snapshot closed even after client storeState opens (prevents streaming hydration #418)", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { result } = renderHook(useCoachPanel, {
      wrapper: CoachPanelProvider,
    });
    act(() => result.current.setOpen(true));
    expect(result.current.open).toBe(true);

    function ServerProbe() {
      const panel = useCoachPanel();
      return (
        <span data-open={String(panel.open)} data-sid={panel.sid}>
          {panel.visible ? "open" : "closed"}
        </span>
      );
    }

    const html = renderToStaticMarkup(
      <CoachPanelProvider>
        <ServerProbe />
      </CoachPanelProvider>,
    );
    expect(html).toContain('data-open="false"');
    expect(html).toContain('data-sid=""');
    expect(html).toContain(">closed<");
  });
});
