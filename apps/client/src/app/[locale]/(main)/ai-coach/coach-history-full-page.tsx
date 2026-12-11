"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowLeft02Icon,
  Cancel01Icon,
  Loading03Icon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { getLoginHrefWithCallback } from "@/lib/auth-callback";
import { cn } from "@/lib/utils";
import {
  AI_COACH_SESSIONS_HISTORY_QUERY_KEY,
  deleteCoachSession,
  fetchCoachSessionsPage,
  invalidateCoachSessionLists,
  patchCoachSession,
  type CoachSessionListItem,
} from "@/api/ai-coach";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CoachHistoryFullPageSessionRow } from "./CoachHistoryFullPageSessionRow";
import type { CoachContainerSurface } from "./coach-thread";
import {
  excludeEmptyCoachHistorySessions,
  getCoachHistoryLineText,
  getCoachHistoryReplyPreview,
} from "./coach-history-list-model";
import { syncDeletedCoachSession } from "./coach-session-deletion";

/** 列表项固定高度（DOM 与虚拟列表 estimate 必须一致） */
const LIST_ITEM_HEIGHT_PX = 90;
const PAGE_TAKE = 25;

/** 与主聊天区同量级版心，列表略收窄更易读 */
const historyColumnClass =
  "mx-auto w-full max-w-lg px-3 sm:max-w-2xl sm:px-5 lg:max-w-3xl";

export type CoachHistoryFullPageProps = {
  /** 嵌在主聊天页：不覆盖 document.title */
  embedded?: boolean;
  /** 嵌在自带顶栏的侧栏中时隐藏内部标题栏 */
  hideHeader?: boolean;
  /** Align outer surfaces with the host container canvas ("background" vs "sidebar"). */
  containerSurface?: CoachContainerSurface;
  /** 左上角返回（关闭全量列表） */
  onBack?: () => void;
  /** 选中会话；调用方负责同时退出历史视图，避免产生两次相互竞争的导航 */
  onPickSession?: (sid: string) => void;
  onSessionDeleted?: (sid: string) => void;
  /** 当前打开的对话 id，用于列表轻量高亮 */
  activeSid?: string;
};

export function CoachHistoryFullPage({
  embedded = false,
  hideHeader = false,
  containerSurface = "background",
  onBack,
  onPickSession,
  onSessionDeleted,
  activeSid,
}: CoachHistoryFullPageProps = {}) {
  const t = useTranslations("AiCoachPage.history");
  const sidebarT = useTranslations("sidebar");
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: authSession } = useViewerSession();
  const publicDemo = usePublicDemo();

  useEffect(() => {
    if (embedded) return;
    const prev = document.title;
    document.title = t("fullPageTitle");
    return () => {
      document.title = prev;
    };
  }, [embedded, t]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [filter, setFilter] = useState<"all" | "weekly" | "monthly">("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const trimmedQuery = searchInput.trim();
  const [editSession, setEditSession] = useState<CoachSessionListItem | null>(
    null,
  );
  const [editTitleValue, setEditTitleValue] = useState("");

  useEffect(() => {
    if (!trimmedQuery) {
      setDebouncedQuery("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedQuery(trimmedQuery), 200);
    return () => window.clearTimeout(timer);
  }, [trimmedQuery]);

  useEffect(() => {
    if (editSession) {
      setEditTitleValue(getCoachHistoryLineText(editSession, ""));
    }
  }, [editSession]);

  const infinite = useInfiniteQuery({
    queryKey:
      filter === "all" && !debouncedQuery
        ? AI_COACH_SESSIONS_HISTORY_QUERY_KEY
        : debouncedQuery
          ? [
              ...AI_COACH_SESSIONS_HISTORY_QUERY_KEY,
              filter,
              "search",
              debouncedQuery,
            ]
          : [...AI_COACH_SESSIONS_HISTORY_QUERY_KEY, "review", filter],
    queryFn: async ({
      pageParam,
      signal,
    }: {
      pageParam: number;
      signal: AbortSignal;
    }) => {
      const page = await fetchCoachSessionsPage(
        pageParam,
        PAGE_TAKE,
        filter === "all" ? "all" : "review",
        filter === "all" ? undefined : filter,
        debouncedQuery ? { query: debouncedQuery, signal } : { signal },
      );
      return page ?? { items: [], nextOffset: null };
    },
    initialPageParam: 0,
    getNextPageParam: (last) =>
      last.nextOffset != null ? last.nextOffset : undefined,
    enabled: Boolean(authSession?.user?.id),
  });

  const rawSessions = useMemo(
    () =>
      excludeEmptyCoachHistorySessions(
        infinite.data?.pages.flatMap((p) => p.items) ?? [],
      ),
    [infinite.data?.pages],
  );

  const sessions = useMemo(() => {
    if (!trimmedQuery || trimmedQuery === debouncedQuery) {
      return rawSessions;
    }
    const needle = trimmedQuery.toLowerCase();
    return rawSessions.filter((session) =>
      [
        getCoachHistoryLineText(session, ""),
        session.title ?? "",
        session.lastMessagePreview ?? "",
        session.lastReplyPreview ?? "",
      ].some((field) => field.toLowerCase().includes(needle)),
    );
  }, [debouncedQuery, rawSessions, trimmedQuery]);

  const virtualizer = useVirtualizer({
    count: sessions.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LIST_ITEM_HEIGHT_PX,
    overscan: 6,
  });

  const patchMutation = useMutation({
    mutationFn: (vars: {
      sid: string;
      body: { title?: string | null; pinned?: boolean };
      closeEdit?: boolean;
    }) => patchCoachSession(vars.sid, vars.body),
    onSuccess: (_data, vars) => {
      invalidateCoachSessionLists(queryClient);
      toast.success(t("toastUpdated"));
      if (vars.closeEdit) setEditSession(null);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t("toastFailed"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (sid: string) => deleteCoachSession(sid),
    onSuccess: (ok, deletedSid) => {
      if (!ok) {
        toast.error(t("toastFailed"));
        return;
      }
      syncDeletedCoachSession(queryClient, deletedSid);
      toast.success(t("toastDeleted"));
      onSessionDeleted?.(deletedSid);
    },
    onError: () => {
      toast.error(t("toastFailed"));
    },
  });

  const requestDelete = useCallback(
    (s: CoachSessionListItem) => {
      toast.message(t("deleteConfirmTitle"), {
        description: t("deleteConfirmDescription"),
        duration: 12_000,
        action: {
          label: t("deleteConfirm"),
          onClick: () => {
            void deleteMutation.mutateAsync(s.id);
          },
        },
        cancel: {
          label: t("cancel"),
          onClick: () => {},
        },
      });
    },
    [deleteMutation, t],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 200;
      if (nearBottom && infinite.hasNextPage && !infinite.isFetchingNextPage) {
        void infinite.fetchNextPage();
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [infinite]);

  const openSession = useCallback(
    (sessionId: string) => {
      if (onPickSession) {
        onPickSession(sessionId);
        return;
      }
      router.push(`/ai-coach?sid=${encodeURIComponent(sessionId)}`);
    },
    [onPickSession, router],
  );

  if (!authSession?.user?.id) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-2 px-4 text-center text-sm text-muted-foreground">
        <p>{t("loginToView")}</p>
        <Button type="button" variant="outline" size="sm" asChild>
          <Link href={getLoginHrefWithCallback()}>{t("goSignIn")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {hideHeader ? null : (
        <header
          className={cn(
            "shrink-0 backdrop-blur-sm",
            containerSurface === "sidebar"
              ? "bg-background/95 supports-[backdrop-filter]:bg-background/80 tablet:bg-sidebar/95 tablet:supports-[backdrop-filter]:bg-sidebar/80"
              : "bg-background/95 supports-[backdrop-filter]:bg-background/80",
          )}
        >
          <div
            className={cn(
              historyColumnClass,
              "flex items-center gap-1 py-3",
            )}
          >
            {onBack ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0 tablet:hidden"
                onClick={onBack}
                aria-label={t("backToCoach")}
              >
                <HugeIcon icon={ArrowLeft02Icon} className="h-4 w-4" />
              </Button>
            ) : null}
            <h1 className="min-w-0 flex-1 text-base font-semibold tracking-tight text-foreground sm:text-lg">
              {t("fullPageTitle")}
            </h1>
          </div>
        </header>
      )}

      <div
        data-coach-history-filters=""
        className={cn(
          "shrink-0",
          containerSurface === "sidebar"
            ? "bg-background tablet:bg-sidebar"
            : "bg-background",
        )}
      >
        <div className={cn(historyColumnClass, "space-y-2 pb-1 pt-2")}>
          <div
            data-coach-history-search=""
            className="flex h-9 items-center gap-2 rounded-control bg-input-surface px-3 transition-shadow focus-within:ring-2 focus-within:ring-ring/40"
          >
            <HugeIcon
              icon={Search01Icon}
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={sidebarT("searchChatsPlaceholder")}
              aria-label={sidebarT("searchChats")}
              maxLength={120}
              className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
            />
            {searchInput ? (
              <button
                type="button"
                data-coach-history-search-clear=""
                aria-label={t("clearSearch")}
                title={t("clearSearch")}
                onClick={() => {
                  setSearchInput("");
                  setDebouncedQuery("");
                  searchInputRef.current?.focus();
                }}
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <HugeIcon
                  icon={Cancel01Icon}
                  className="size-3.5"
                  aria-hidden="true"
                />
              </button>
            ) : null}
          </div>
          <div
            role="group"
            aria-label={t("filterAria")}
            className="inline-flex items-center gap-1 rounded-control bg-muted p-1 text-caption"
          >
            {(
              [
                { id: "all", label: t("filterAll") },
                { id: "weekly", label: t("filterWeekly") },
                { id: "monthly", label: t("filterMonthly") },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={filter === option.id}
                onClick={() => setFilter(option.id)}
                className={cn(
                  "rounded-control px-3 py-1 text-caption font-medium transition-colors",
                  filter === option.id
                    ? "bg-card text-foreground shadow-card"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        ref={scrollRef}
        data-coach-history-scroll=""
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain",
          containerSurface === "sidebar"
            ? "bg-background tablet:bg-sidebar"
            : "bg-background",
        )}
      >
        <div className={cn(historyColumnClass, "pb-6 pt-2 sm:pt-3")}>
          {infinite.isPending ? (
            <div className="flex justify-center py-20 text-muted-foreground">
              <HugeIcon icon={Loading03Icon} className="h-8 w-8 animate-spin" />
            </div>
          ) : sessions.length === 0 ? (
            <p className="py-20 text-center text-sm text-muted-foreground">
              {trimmedQuery
                ? sidebarT("searchChatsEmpty")
                : filter === "all"
                  ? t("empty")
                  : t("emptyReviews")}
            </p>
          ) : (
            <div
              className="relative w-full"
              style={{ height: virtualizer.getTotalSize() }}
            >
              {virtualizer.getVirtualItems().map((vi) => {
                const s = sessions[vi.index];
                if (!s) return null;
                const title = getCoachHistoryLineText(s, t("untitled"));
                const replyPreview =
                  getCoachHistoryReplyPreview(s) ?? t("noReply");

                const isRowActive = Boolean(activeSid && s.id === activeSid);

                return (
                  <div
                    key={s.id}
                    className="absolute left-0 top-0 box-border w-full py-1"
                    style={{
                      height: LIST_ITEM_HEIGHT_PX,
                      transform: `translateY(${vi.start}px)`,
                    }}
                  >
                    <CoachHistoryFullPageSessionRow
                      active={isRowActive}
                      badgeLabel={
                        s.reviewScope === "weekly"
                          ? t("filterWeekly")
                          : s.reviewScope === "monthly"
                            ? t("filterMonthly")
                            : undefined
                      }
                      deleteAriaLabel={t("deleteAria")}
                      deletePending={deleteMutation.isPending}
                      editAriaLabel={t("editTitleAria")}
                      onDelete={() => requestDelete(s)}
                      onEdit={() => setEditSession(s)}
                      onOpen={() => openSession(s.id)}
                      onTogglePin={() => {
                        patchMutation.mutate({
                          sid: s.id,
                          body: { pinned: !s.pinnedAt },
                        });
                      }}
                      pinAriaLabel={t("pinAria")}
                      replyPreview={replyPreview}
                      readOnly={publicDemo.active}
                      session={s}
                      title={title}
                      unpinAriaLabel={t("unpinAria")}
                    />
                  </div>
                );
              })}
            </div>
          )}
          {infinite.isFetchingNextPage ? (
            <div className="flex justify-center py-6 text-muted-foreground">
              <HugeIcon icon={Loading03Icon} className="h-5 w-5 animate-spin" />
            </div>
          ) : null}
        </div>
      </div>

      <Dialog
        open={!!editSession}
        onOpenChange={(o) => !o && setEditSession(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("editTitleDialogTitle")}</DialogTitle>
          </DialogHeader>
          <Input
            disabled={publicDemo.active}
            value={editTitleValue}
            onChange={(e) => setEditTitleValue(e.target.value)}
            placeholder={t("editTitlePlaceholder")}
            maxLength={200}
            className="mt-2"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (editSession) {
                  patchMutation.mutate({
                    sid: editSession.id,
                    body: { title: editTitleValue.trim() || null },
                    closeEdit: true,
                  });
                }
              }
            }}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditSession(null)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={publicDemo.active || patchMutation.isPending}
              onClick={() => {
                if (!editSession) return;
                patchMutation.mutate({
                  sid: editSession.id,
                  body: { title: editTitleValue.trim() || null },
                  closeEdit: true,
                });
              }}
            >
              {t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
