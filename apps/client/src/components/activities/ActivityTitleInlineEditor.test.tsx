import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zhMessages from "../../../../../packages/messages/client-core/zh.json";
import type { Activity } from "@/api/activities";
import { queryKeys } from "@/lib/query-keys";
import { ActivityTitleInlineEditor } from "./ActivityTitleInlineEditor";

const mocks = vi.hoisted(() => ({
  updateActivityTitle: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/api/activities", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/api/activities")>();
  return {
    ...original,
    updateActivityTitle: (...args: unknown[]) =>
      mocks.updateActivityTitle(...args),
  };
});

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mocks.toastSuccess(...args),
    error: (...args: unknown[]) => mocks.toastError(...args),
  },
}));

function renderEditor(
  props: Partial<React.ComponentProps<typeof ActivityTitleInlineEditor>> = {},
  queryClient?: QueryClient,
) {
  const client =
    queryClient ??
    new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = props.onClose ?? vi.fn();
  const onUpdated = props.onUpdated ?? vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <ActivityTitleInlineEditor
          hashId="act-1"
          currentActivityName="Evening Run"
          currentTitleSource="AUTO"
          localizedActivityTitle="晚间跑步"
          onClose={onClose}
          onUpdated={onUpdated}
          {...props}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...view, queryClient: client, onClose, onUpdated };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("ActivityTitleInlineEditor", () => {
  it("focuses the borderless input, guards IME Enter, submits trimmed title, and syncs TanStack Query caches", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData<Activity>(queryKeys.activity.detail("act-1"), {
      id: 1,
      hashId: "act-1",
      activityName: "Evening Run",
      titleSource: "AUTO",
      originalTitle: null,
      sportType: "RUN",
    });
    mocks.updateActivityTitle.mockResolvedValueOnce({
      hashId: "act-1",
      activityId: 1,
      activityName: "奥森节奏跑 10K",
      titleSource: "USER_CUSTOM",
      originalTitle: null,
    });

    const { onClose, onUpdated } = renderEditor({}, queryClient);

    const input = screen.getByLabelText("活动标题") as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("晚间跑步");
    expect(input.maxLength).toBe(200);
    expect(input.className).toContain("border-0");
    expect(input.className).toContain("bg-muted");

    fireEvent.change(input, { target: { value: "  奥森节奏跑 10K  " } });

    // Safari IME confirmation (keyCode 229) must NOT prematurely submit
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(mocks.updateActivityTitle).not.toHaveBeenCalled();

    // Standard Enter submits
    fireEvent.keyDown(input, { key: "Enter", keyCode: 13 });

    await waitFor(() => {
      expect(mocks.updateActivityTitle).toHaveBeenCalledWith(
        "act-1",
        "奥森节奏跑 10K",
      );
    });
    expect(onUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        activityName: "奥森节奏跑 10K",
        titleSource: "USER_CUSTOM",
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(
      queryClient.getQueryData<Activity>(queryKeys.activity.detail("act-1")),
    ).toMatchObject({
      activityName: "奥森节奏跑 10K",
      titleSource: "USER_CUSTOM",
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("活动标题已更新");
  });

  it("shows linked-workout clarification hint and prefills activity title rather than workout name", () => {
    renderEditor({
      currentActivityName: "Evening Run",
      currentTitleSource: "AUTO",
      localizedActivityTitle: "晚间跑步",
      usesLinkedWorkoutTitle: true,
      surfaceVariant: "muted",
    });

    const input = screen.getByLabelText("活动标题") as HTMLInputElement;
    expect(input.value).toBe("晚间跑步");
    expect(input.className).toContain("bg-card");
    expect(
      screen.getByText("正在编辑活动自身标题，不会修改关联课表名称。"),
    ).toBeVisible();
  });

  it("cancels on Escape without calling API and supports one-click reset to default (null)", async () => {
    mocks.updateActivityTitle.mockResolvedValueOnce({
      hashId: "act-1",
      activityId: 1,
      activityName: "Evening Run",
      titleSource: "AUTO",
      originalTitle: null,
    });

    const { onClose } = renderEditor({
      currentActivityName: "自定义跑步",
      currentTitleSource: "USER_CUSTOM",
      localizedActivityTitle: "自定义跑步",
    });

    const input = screen.getByLabelText("活动标题");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mocks.updateActivityTitle).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "恢复默认标题" }));

    await waitFor(() => {
      expect(mocks.updateActivityTitle).toHaveBeenCalledWith("act-1", null);
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("已恢复默认标题");
  });

  it("surfaces API errors inline without silently swallowing failures", async () => {
    mocks.updateActivityTitle.mockRejectedValueOnce(new Error("标题保存失败"));

    const { onClose } = renderEditor();
    const input = screen.getByLabelText("活动标题");
    fireEvent.change(input, { target: { value: "新标题" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("标题保存失败");
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});
