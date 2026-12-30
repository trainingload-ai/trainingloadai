import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { CompetitionEvent } from "@/api/competition-events";
import { ApiFetchError } from "@/lib/api";
import zh from "../../../../../packages/messages/client-core/zh.json";
import {
  CalendarScheduleItemDialog,
  type CalendarScheduleItemDialogState,
} from "./calendar-schedule-item-dialog";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  marker: vi.fn(),
  replaceRange: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));
vi.mock("@/api/calendar-markers", () => ({
  useBatchUpsertCalendarDayMarkers: () => ({
    isPending: false,
    mutateAsync: mocks.marker,
  }),
  useReplaceCalendarDayMarkersRange: () => ({
    isPending: false,
    mutateAsync: mocks.replaceRange,
  }),
}));
vi.mock("@/api/competition-events", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/competition-events")>()),
  createCompetitionEvent: mocks.create,
  updateCompetitionEvent: mocks.update,
  getCurrentCompetitionImpact: vi.fn(async () => null),
}));
vi.mock("@/components/competition/competition-form-controls", () => ({
  CompetitionSportPicker: () => <div>运动类型</div>,
}));
const width = window.innerWidth;
const originalHasPointerCapture = Element.prototype.hasPointerCapture;
Element.prototype.hasPointerCapture = () => false;
afterAll(() => {
  if (originalHasPointerCapture)
    Element.prototype.hasPointerCapture = originalHasPointerCapture;
  else Reflect.deleteProperty(Element.prototype, "hasPointerCapture");
});
beforeEach(() => {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: 1440,
  });
  vi.clearAllMocks();
  mocks.create.mockResolvedValue({});
  mocks.update.mockResolvedValue({});
  mocks.marker.mockResolvedValue({});
  mocks.replaceRange.mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: width,
  });
});

function mount(
  state: Partial<CalendarScheduleItemDialogState> = {},
  viewportWidth = 1440,
  lockedType?: CalendarScheduleItemDialogState["type"],
) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: viewportWidth,
  });
  const onClose = vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider
        locale="zh"
        timeZone="Asia/Shanghai"
        messages={zh}
      >
        <CalendarScheduleItemDialog
          state={{
            open: true,
            mode: "create",
            type: "REST",
            startDate: "2026-12-08",
            endDate: "2026-12-10",
            ...state,
          }}
          lockedType={lockedType}
          onClose={onClose}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), onClose };
}

describe("one dialog for races and schedule markers", () => {
  it("switches between a marker and a race inside the same open dialog", async () => {
    const { user, onClose } = mount();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAccessibleName("添加休息日");
    await user.click(screen.getByRole("combobox", { name: "类型" }));
    await user.click(screen.getByRole("option", { name: "赛事" }));
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(screen.getByLabelText("赛事名称")).toBeVisible();
    expect(
      screen.getAllByRole("radio").map((radio) => radio.getAttribute("value")),
    ).toEqual(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
    expect(screen.queryByLabelText(/距离|赛事目标|地点|开始时间/)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("names the mobile sheet using the same visible title", async () => {
    mount({ type: "COMPETITION" }, 375);
    expect(
      await screen.findByRole("dialog", { name: "添加赛事" }),
    ).toBeVisible();
  });

  it("saves the chosen grade and independent start/end days only after submission", async () => {
    const { user, onClose } = mount({ type: "COMPETITION" });
    await user.type(screen.getByLabelText("赛事名称"), "冬季赛");
    await user.click(screen.getByRole("radio", { name: "D 较低" }));
    expect(mocks.create).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "冬季赛",
          startDate: "2026-12-08",
          endDate: "2026-12-10",
          startTimeMinute: null,
          importance: "LOW",
        }),
        expect.any(String),
      ),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("keeps empty names editable and focuses the required field instead of submitting", async () => {
    const { user } = mount({ type: "COMPETITION" });
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      zh.CompetitionEvents.validation.nameRequired,
    );
    expect(screen.getByLabelText("赛事名称")).toHaveFocus();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("saves inclusive marker days with a description in the shared form", async () => {
    const { user } = mount({ type: "NOTE", note: "赛前安排\n充分睡眠" });
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(mocks.marker).toHaveBeenCalledWith({
        dates: ["2026-12-08", "2026-12-09", "2026-12-10"],
        type: "NOTE",
        note: "赛前安排\n充分睡眠",
      }),
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("keeps completed events from offering cancellation and hides actions while editing", async () => {
    const event = {
      id: "completed-race",
      title: "已完成赛事",
      startDate: "2026-12-01",
      sportType: "RUN",
      importance: "HIGH",
      version: 1,
      status: "COMPLETED",
    } as CompetitionEvent;
    const { user } = mount({
      type: "COMPETITION",
      mode: "view",
      competition: event,
    });
    expect(
      screen.queryByRole("button", {
        name: zh.CompetitionEvents.actions.cancelEvent,
      }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "删除" })).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: zh.CompetitionEvents.actions.edit }),
    );
    expect(screen.queryByRole("button", { name: "删除" })).toBeNull();
  });

  it("allows loading the server version after a race version conflict", async () => {
    const event = {
      id: "race-one",
      title: "原始赛事",
      startDate: "2026-12-08",
      endDate: null,
      sportType: "RUN",
      importance: "HIGH",
      version: 1,
      goalType: "FINISH",
    } as CompetitionEvent;
    const latest = { ...event, version: 2, title: "已更新赛事" };
    mocks.update.mockRejectedValueOnce(
      new ApiFetchError(
        "Version conflict",
        409,
        "COMPETITION_EVENT_VERSION_CONFLICT",
        { latest },
      ),
    );
    const { user } = mount({
      type: "COMPETITION",
      mode: "edit",
      competition: event,
    });
    await user.click(screen.getByRole("button", { name: "保存" }));
    await user.click(
      await screen.findByRole("button", {
        name: zh.CompetitionEvents.conflict.useServer,
      }),
    );
    expect(screen.getByLabelText("赛事名称")).toHaveValue("已更新赛事");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenLastCalledWith(
        "race-one",
        2,
        expect.objectContaining({ title: "已更新赛事" }),
      ),
    );
  });

  it("locks pure competition mode by hiding the type selector and using competition copy", async () => {
    const { user, onClose } = mount(
      { type: "REST", mode: "create" },
      1440,
      "COMPETITION",
    );
    expect(screen.getByRole("dialog")).toHaveAccessibleName("添加赛事");
    expect(screen.queryByRole("combobox", { name: "类型" })).toBeNull();
    expect(
      screen.getByText(zh.CalendarSchedule.dialog.competitionDescription),
    ).toBeVisible();
    await user.type(screen.getByLabelText("赛事名称"), "春季半马");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({ title: "春季半马" }),
        expect.any(String),
      ),
    );
    expect(mocks.marker).not.toHaveBeenCalled();
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("renders competition detail footer actions with matching 32px desktop button sizing", () => {
    const event = {
      id: "planned-race",
      title: "上海马拉松",
      startDate: "2027-11-28",
      sportType: "RUN",
      importance: "CRITICAL",
      version: 1,
      status: "PLANNED",
    } as CompetitionEvent;
    mount({
      type: "COMPETITION",
      mode: "view",
      competition: event,
    });

    const cancelButton = screen.getByRole("button", {
      name: zh.CalendarSchedule.actions.cancel,
    });
    const editButton = screen.getByRole("button", {
      name: zh.CompetitionEvents.actions.edit,
    });

    for (const button of [cancelButton, editButton]) {
      expect(button.className).toContain("pc:h-8");
      expect(button.className).toContain("pc:px-3");
      expect(button.className).toContain("pc:text-xs");
      expect(button.className).toContain("pc:rounded-control");
    }
  });

  it("switches a competition dialog from view to edit without auto-submitting or firing saved toast", async () => {
    const event = {
      id: "race-edit-click",
      title: "10 公里测试跑",
      startDate: "2027-03-21",
      endDate: null,
      sportType: "RUN",
      importance: "MEDIUM",
      version: 1,
      status: "PLANNED",
      goalType: "FINISH",
    } as CompetitionEvent;
    const { user, onClose } = mount({
      type: "COMPETITION",
      mode: "view",
      competition: event,
    });

    const editButton = screen.getByRole("button", {
      name: zh.CompetitionEvents.actions.edit,
    });
    let clickDefaultPrevented = false;
    document.addEventListener(
      "click",
      (domEvent) => {
        clickDefaultPrevented = domEvent.defaultPrevented;
      },
      { once: true },
    );
    await user.click(editButton);

    // Must mount a distinct DOM button (preventing React in-place button->submit
    // mutation) and prevent default click submission without auto-saving.
    const saveButton = screen.getByRole("button", {
      name: zh.CalendarSchedule.actions.save,
    });
    expect(saveButton).toBeVisible();
    expect(saveButton).not.toBe(editButton);
    expect(clickDefaultPrevented).toBe(true);
    expect(screen.getByLabelText("赛事名称")).toHaveValue("10 公里测试跑");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Explicitly clicking Save afterwards submits exactly once
    await user.click(saveButton);
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        zh.CompetitionEvents.feedback.saved,
      ),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
});
