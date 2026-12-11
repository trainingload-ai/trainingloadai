import { describe, expect, it } from "vitest";
import {
  calendarSaveFromMessage,
  calendarSaveAssessment,
} from "./coach-calendar-save-message";
import type { CoachMessageView } from "./coach-chat-provider";
const saved = {
  kind: "calendar_draft_saved" as const,
  planId: "plan",
  draftId: "draft",
  revision: 5,
  title: "Plan",
  changes: 1,
};
const message = (parts: unknown[]) =>
  ({
    id: "user",
    role: "user",
    ui: { parts },
    content: [],
  }) as unknown as CoachMessageView;
it("renders a saved receipt only for the explicit calendar save action", () => {
  expect(
    calendarSaveFromMessage(message([{ type: "text", text: "Hello" }])),
  ).toBeNull();
  expect(
    calendarSaveFromMessage(
      message([
        {
          type: "data-coach-user-tool-result",
          data: { toolUseId: "client:calendar_draft_saved", content: saved },
        },
      ]),
    ),
  ).toEqual(saved);
});
it("evaluates completion from run status, calendar edit activity, or answer text without relying on dead PlanCalendarEdit parts", () => {
  const emptyReply = message([]);
  const activityReply = message([
    {
      type: "data-coach-activity",
      data: {
        status: "completed",
        toolName: "plan.calendar_edit",
        calendarEdit: { planId: "plan" },
      },
    },
  ]);
  const textReply = message([{ type: "text", text: "已评估你的草稿变更。" }]);
  const interruptedRun = message([
    {
      type: "data-coach-run",
      data: { attemptId: "att-1", status: "interrupted" },
    },
  ]);
  expect(calendarSaveAssessment(saved, [], false)).toBe("waitingForCoach");
  expect(calendarSaveAssessment(saved, [], true)).toBe("evaluating");
  expect(calendarSaveAssessment(saved, [emptyReply], false)).toBe(
    "reviewIncomplete",
  );
  expect(calendarSaveAssessment(saved, [interruptedRun], false)).toBe(
    "reviewIncomplete",
  );
  expect(calendarSaveAssessment(saved, [activityReply], false)).toBe(
    "evaluated",
  );
  expect(calendarSaveAssessment(saved, [textReply], false)).toBe("evaluated");
});

it("keeps an interrupted assessment incomplete even after activity succeeded", () => {
  const reply = {
    ...message([
      {
        type: "data-coach-activity",
        data: { status: "completed", toolName: "plan.calendar_edit" },
      },
    ]),
    content: [
      {
        type: "data",
        name: "coach-turn-error",
        data: { code: "model_unavailable" },
      },
    ],
  } as CoachMessageView;
  expect(calendarSaveAssessment(saved, [reply], false)).toBe(
    "reviewIncomplete",
  );
});

it("allows a successful retry to complete a previously interrupted assessment", () => {
  const failed = {
    ...message([]),
    content: [
      {
        type: "data",
        name: "coach-turn-error",
        data: { code: "model_unavailable" },
      },
    ],
  } as CoachMessageView;
  const success = message([
    {
      type: "data-coach-run",
      data: { attemptId: "att-2", status: "completed" },
    },
    { type: "text", text: "评估完成" },
  ]);
  expect(calendarSaveAssessment(saved, [failed, success], false)).toBe(
    "evaluated",
  );
});

it("shows the saved receipt in the current thread and advances only after its assessment reply", async () => {
  const { render, screen } = await import("@testing-library/react");
  const { NextIntlClientProvider } = await import("next-intl");
  const messages = (await import("../../../../../../../packages/messages/client-core/zh.json")).default;
  const { CoachChatProvider, CoachMessageProvider, useCoachThread } = await import("./coach-chat-provider");
  const { CoachCalendarSaveMessage } = await import("./coach-calendar-save-message");
  function Receipt() {
    const row = useCoachThread(state => state.messages.find(m => m.role === "user"));
    return row ? <CoachMessageProvider id={row.id}><CoachCalendarSaveMessage saved={saved}/></CoachMessageProvider> : null;
  }
  const user = {id:"save",role:"user",parts:[{type:"data-coach-user-tool-result",data:{toolUseId:"client:calendar_draft_saved",content:saved}}]};
  const view = (rows: unknown[], status: string) => <NextIntlClientProvider locale="zh" messages={messages}><CoachChatProvider chat={{messages:rows,status} as any} onStopError={()=>{}}><Receipt/></CoachChatProvider></NextIntlClientProvider>;
  const ui = render(view([],"ready"));
  ui.rerender(view([user],"submitted"));
  await screen.findByText("已保存，等待教练评估");
  const assessed = {
    id: "assessment",
    role: "assistant",
    parts: [
      {
        type: "data-coach-run",
        data: { attemptId: "att-1", status: "completed" },
      },
      { type: "text", text: "课表已核对完成。" },
    ],
  };
  ui.rerender(view([user,assessed],"ready"));
  await screen.findByText("已保存，教练评估完成");
  ui.unmount();
});
