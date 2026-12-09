import type { QueryClient } from "@tanstack/react-query";
import { createCoachCourseChangeRefresh } from "./coach-course-change-refresh";

/** One shared cache across conversations, with notifications across browser tabs. */
export function connectCoachCourseChangeSync(
  client: QueryClient,
  userId: string,
) {
  const refresh = createCoachCourseChangeRefresh(client);
  const channel =
    typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel(`coach-course-changes:${userId}`);
  const reload = () => refresh.finish(false);
  const announce = () => channel?.postMessage("changed");
  if (channel)
    channel.onmessage = (event) => {
      if (event.data === "changed") reload();
    };
  const hasActiveDraftQueries = () =>
    client
      .getQueryCache()
      .findAll({
        type: "active",
        predicate: (query) =>
          [
            "calendar-working-drafts",
            "calendar-working-draft",
            "coach-pending-entity-proposals",
          ].includes(String(query.queryKey[0])),
      })
      .length > 0;
  const visible = () => {
    if (document.visibilityState === "visible" && hasActiveDraftQueries()) {
      reload();
    }
  };
  window.addEventListener("coach-course-changes", announce);
  document.addEventListener("visibilitychange", visible);
  const unsubscribeMutations = client.getMutationCache().subscribe((event) => {
    if (
      event.type === "updated" &&
      ["success", "error"].includes(event.action.type) &&
      ["calendar-working-command", "coach-pending-course-changes"].includes(
        String(event.mutation.options.mutationKey?.[0]),
      )
    )
      announce();
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline: number | undefined;
  const schedule = () => {
    const deadlines = client
      .getQueriesData({
        type: "active",
        predicate: (query) =>
          ["calendar-working-drafts", "calendar-working-draft"].includes(
            String(query.queryKey[0]),
          ),
      })
      .flatMap(([, data]) =>
        (Array.isArray(data) ? data : [data]).flatMap((item) => {
          const date = (item as { timeContext?: { refreshAt?: string } } | null)
            ?.timeContext?.refreshAt;
          const value = date ? Date.parse(date) : NaN;
          return Number.isFinite(value) ? [value] : [];
        }),
      );
    const next = deadlines.length ? Math.min(...deadlines) : undefined;
    if (next === deadline) return;
    clearTimeout(timer);
    deadline = next;
    if (next !== undefined)
      timer = setTimeout(reload, Math.max(0, next - Date.now() + 50));
  };
  const unsubscribeQueries = client.getQueryCache().subscribe((event) => {
    if (
      ["removed", "observerAdded", "observerRemoved"].includes(event.type) ||
      (event.type === "updated" && event.action.type === "success")
    )
      schedule();
  });
  schedule();
  return () => {
    clearTimeout(timer);
    unsubscribeQueries();
    unsubscribeMutations();
    refresh.cancel();
    channel?.close();
    window.removeEventListener("coach-course-changes", announce);
    document.removeEventListener("visibilitychange", visible);
  };
}
