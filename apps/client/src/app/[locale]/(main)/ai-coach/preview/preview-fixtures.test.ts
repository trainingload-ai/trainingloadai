import { afterEach, describe, expect, it, vi } from "vitest";
import { installPreviewTransport } from "./preview-fixtures";

let restore: (() => void) | undefined;
afterEach(() => {
  restore?.();
  vi.restoreAllMocks();
});

describe("isolated sidebar gallery", () => {
  it("keeps independent save, discard, and confirm outcomes distinct across reads", async () => {
    restore = installPreviewTransport(vi.fn());
    const path =
      "/api/proxy/plans/workouts/independent-drafts/preview-independent";
    const write = async (action: string) =>
      (
        await (
          await window.fetch(path, {
            method: "PUT",
            body: JSON.stringify({
              action,
              workout: { name: "Changed course" },
            }),
          })
        ).json()
      ).data;
    expect((await write("SAVE")).state).toBe("READY");
    expect((await (await window.fetch(path)).json()).data.workout.name).toBe(
      "Changed course",
    );
    expect((await write("DISCARD")).state).toBe("DISCARDED");
    expect((await write("CONFIRM")).state).toBe("APPLIED");
  });
  it("starts and edits a published calendar draft and supports undo", async () => {
    restore = installPreviewTransport(vi.fn());
    const path = "/api/proxy/plans/preview-plan/calendar-working-draft";
    const read = async (url: string, method = "GET", body?: object) =>
      (
        await (
          await window.fetch(url, {
            method,
            body: body && JSON.stringify(body),
          })
        ).json()
      ).data;
    expect(await read(path)).toBeNull();
    const draft = await read(path, "POST");
    expect(draft.edits).toEqual([]);
    const command = `${path}/${draft.id}`;
    await read(command, "PUT", {
      edits: [
        { kind: "SKIP", workoutId: "preview-workout-1", expectedRevision: 1 },
      ],
    });
    expect((await read(path)).edits).toHaveLength(1);
    await read(`${command}/undo`, "POST", {
      workoutIds: ["preview-workout-1"],
    });
    expect((await read(path)).edits).toEqual([]);
  });
  it("serves plans and lifecycle changes in memory without calling the real API", async () => {
    const network = vi.spyOn(window, "fetch");
    restore = installPreviewTransport(vi.fn());
    const read = async (path: string, method = "GET") =>
      (await (await window.fetch(`/api/proxy${path}`, { method })).json()).data;
    expect((await read("/plans/preview-plan")).plan.status).toBe("ACTIVE");
    expect((await read("/plans/preview-plan/pause", "POST")).plan.status).toBe(
      "PAUSED",
    );
    expect((await read("/plans/preview-plan")).plan.status).toBe("PAUSED");
    await read("/unknown-preview-api", "DELETE");
    expect(network).not.toHaveBeenCalled();
  });

  it("restores the previous transport on exit and keeps non-API assets working", async () => {
    const network = vi
      .spyOn(window, "fetch")
      .mockResolvedValue(new Response("asset"));
    const previous = window.fetch;
    restore = installPreviewTransport(vi.fn());
    await window.fetch("/_next/static/test.js");
    expect(network).toHaveBeenCalledTimes(1);
    restore();
    expect(window.fetch).toBe(previous);
  });
});
