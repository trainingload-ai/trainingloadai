import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import {
  CoachQuestionDock,
  CoachQuestionFlowProvider,
  CoachQuestionSurface,
} from "./coach-question-flow";
import { CoachQuestionCard } from "./coach-question-card";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import messages from "../../../../../../../packages/messages/client-core/zh.json";

const runtime = vi.hoisted(() => ({
  messages: [] as { ui: CoachUiMessage }[],
}));
vi.mock("./coach-chat-provider", () => ({
  useCoachThread: (select: (state: unknown) => unknown) => select(runtime),
}));
function pending(id: string, runId = id, attemptId = id): CoachUiMessage {
  return {
    id,
    role: "assistant",
    parts: [
      {
        type: "data-coach-run",
        data: {
          runId,
          attemptId,
          messageId: id,
          revision: 1,
          status: "awaiting_input",
          startedAt: "2026-10-09T00:00:00Z",
          executionMs: 0,
          previousExecutionMs: 0,
          pendingInteractionId: id,
        },
      },
      {
        type: "data-coach-tool",
        data: {
          toolCallId: "q",
          name: "AskUserQuestion",
          input: {
            questions: [
              {
                id: "goal",
                header: "目标",
                question: "你的目标？",
                options: [
                  { value: "a", label: "提升体能", description: "循序渐进" },
                  { value: "b", label: "恢复", description: "保持轻松" },
                ],
              },
            ],
          },
        },
      },
      {
        type: "data-coach-interaction",
        data: {
          interactionId: id,
          runId,
          questionMessageId: id,
          questionToolCallId: "q",
          revision: 1,
          status: "pending",
        },
      },
    ],
  };
}
const prompt = {
  questions: [{
    id: "goal",
    header: "目标",
    question: "你的目标？",
    multiSelect: false,
    options: [
      { value: "a", label: "提升体能", description: "循序渐进" },
      { value: "b", label: "恢复", description: "保持轻松" },
    ],
  }],
};
const submit = vi.fn();

function Fixture() {
  return (
    <NextIntlClientProvider locale="zh" messages={messages}>
      <CoachQuestionFlowProvider>
        <section data-testid="transcript">
          {runtime.messages.map(({ ui }) => (
            <CoachQuestionSurface key={ui.id} id={`${ui.id}:q`}>
              {({ inactive, ...presentation }) => (
                <CoachQuestionCard {...presentation} prompt={prompt} disabled={inactive} onSubmit={submit} onSkip={() => {}} />
              )}
            </CoachQuestionSurface>
          ))}
        </section>
        <CoachQuestionDock>
          <input aria-label="composer" />
        </CoachQuestionDock>
      </CoachQuestionFlowProvider>
    </NextIntlClientProvider>
  );
}

describe("Coach question preview and answer dock", () => {
  it("opens the dock from an unselected transcript option and covers the draft until dismissal", () => {
    submit.mockClear();
    runtime.messages = [{ ui: pending("m1") }];
    const { container } = render(<Fixture />);
    const transcript = within(screen.getByTestId("transcript"));
    const composer = screen.getByRole("textbox", { name: "composer" });
    fireEvent.change(composer, { target: { value: "还没发出的消息" } });
    const preview = screen.getByTestId("transcript").querySelector("[data-coach-question-preview]");
    expect(preview).not.toBeNull();
    expect(transcript.getAllByRole("radio")).toHaveLength(2);
    expect(transcript.getAllByRole("radio").every((option) => !(option as HTMLInputElement).checked)).toBe(true);
    expect(composer.closest("[data-coach-composer-layer]")).not.toHaveAttribute("inert");

    fireEvent.click(transcript.getByRole("radio", { name: /提升体能/ }));
    const dock = within(container.querySelector<HTMLElement>("[data-coach-question-dock]")!);
    expect(dock.getByRole("radio", { name: /提升体能/ })).toBeChecked();
    expect(transcript.queryByRole("radio")).toBeNull();
    expect(screen.getByTestId("transcript").querySelector("[data-coach-question-preview]")).toBe(preview);
    expect(preview).toHaveClass("invisible");
    expect(composer.closest("[data-coach-composer-layer]")).toHaveAttribute("inert");
    expect(composer).toHaveValue("还没发出的消息");
    expect(submit).not.toHaveBeenCalled();

    fireEvent.click(dock.getByRole("button", { name: /收起|关闭/ }));
    expect(transcript.getByRole("radio", { name: /提升体能/ })).not.toBeChecked();
    expect(screen.getByRole("textbox", { name: "composer" })).toBe(composer);
    expect(composer).toHaveValue("还没发出的消息");
  });

  it("never enables a stale attempt's question after the same run advances", () => {
    runtime.messages = [
      { ui: pending("m1", "r", "attempt1") },
      { ui: pending("m2", "r", "attempt2") },
    ];
    render(<Fixture />);
    const [stale, current] = screen.getAllByRole("radio", { name: /提升体能/ });
    expect(stale).toBeDisabled();
    expect(current).not.toBeDisabled();
  });
});
