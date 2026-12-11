import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachComposer } from "./coach-assistant-composer";
vi.mock("@/components/coach-panel/CoachPendingChangesBar", () => ({
  CoachPendingChangesBar: () => null,
}));

const runtime = vi.hoisted(() => ({
  isRunning: false,
  demoActive: false,
  messages: [
    {
      role: "assistant",
      content: [
        { type: "data", name: "coach-status", data: { status: "tool_run" } },
        {
          type: "data",
          name: "coach-tool-progress",
          data: { status: "start", toolName: "activity.recent" },
        },
      ],
    },
  ],
  append: vi.fn(),
  stop: vi.fn(),
}));
vi.mock("./coach-chat-provider", () => ({
  useCoachThread: (select: (state: typeof runtime) => unknown) =>
    select(runtime),
  useCoachActions: () => runtime,
}));
vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: runtime.demoActive }),
}));
beforeEach(() => {
  runtime.demoActive = false;
  runtime.isRunning = false;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe.each(["start", "footer", "embedded"] as const)(
  "%s composer",
  (variant) => {
    it.each([false, true])(
      "omits the status strip while retaining controls (running=%s)",
      (running) => {
        runtime.isRunning = running;
        const { container } = render(
          <NextIntlClientProvider locale="zh" messages={messages}>
            <CoachComposer variant={variant} />
          </NextIntlClientProvider>,
        );
        expect(screen.queryByText("智能教练")).toBeNull();
        expect(screen.queryByText("已就绪")).toBeNull();
        expect(screen.queryByText("正在读取最近训练活动")).toBeNull();
        expect(
          container.querySelector("[data-coach-context-trigger]"),
        ).toHaveAccessibleName(
          messages.AiCoachPage.status.contextWindow.ariaIdle,
        );
        const form = container.querySelector("form")!;
        expect(form.parentElement?.children.length).toBe(1); // no empty status-bar row
        expect(
          form.querySelector("[data-coach-context-trigger]"),
        ).not.toBeNull();
        if (running) {
          const stop = screen.getByRole("button", { name: "停止" });
          expect(stop).toHaveTextContent(/^$/);
          fireEvent.click(stop);
          expect(runtime.stop).toHaveBeenCalledOnce();
        } else {
          const send = screen.getByRole("button", { name: "发送" });
          expect(send).toBeVisible();
          expect(send).toBeDisabled();
          expect(send).toHaveTextContent(/^$/);
          fireEvent.change(screen.getByRole("textbox"), {
            target: { value: "查看最近训练" },
          });
          expect(send).toBeEnabled();
          fireEvent.click(send);
          expect(runtime.append).toHaveBeenCalledWith("查看最近训练");
        }
      },
    );

    it("toggles deep thinking mode and disables while running or in demo mode", () => {
      const onChange = vi.fn();
      const { rerender } = render(
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CoachComposer
            variant={variant}
            thinkingEnabled={false}
            onThinkingEnabledChange={onChange}
          />
        </NextIntlClientProvider>,
      );

      const toggle = screen.getByRole("button", {
        name: messages.AiCoachPage.composer.deepThinking,
      });
      expect(toggle).toHaveAttribute("aria-pressed", "false");
      expect(toggle).toBeEnabled();
      fireEvent.click(toggle);
      expect(onChange).toHaveBeenCalledWith(true);

      rerender(
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CoachComposer
            variant={variant}
            thinkingEnabled
            onThinkingEnabledChange={onChange}
          />
        </NextIntlClientProvider>,
      );
      expect(toggle).toHaveAttribute("aria-pressed", "true");
      expect(toggle.className).toContain("bg-brand-soft");
      fireEvent.click(toggle);
      expect(onChange).toHaveBeenLastCalledWith(false);

      runtime.isRunning = true;
      rerender(
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CoachComposer
            variant={variant}
            thinkingEnabled
            onThinkingEnabledChange={onChange}
          />
        </NextIntlClientProvider>,
      );
      expect(toggle).toBeDisabled();

      runtime.isRunning = false;
      runtime.demoActive = true;
      rerender(
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CoachComposer
            variant={variant}
            thinkingEnabled={false}
            onThinkingEnabledChange={onChange}
          />
        </NextIntlClientProvider>,
      );
      expect(toggle).toBeDisabled();
    });
  },
);
