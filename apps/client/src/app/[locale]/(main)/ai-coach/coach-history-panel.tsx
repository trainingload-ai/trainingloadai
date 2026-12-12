"use client";

import { useGuestAccessText } from "@deployment/managed-ui";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Add01Icon,
  ArrowRight01Icon,
  FilterHorizontalIcon,
  HistoryIcon,
  Loading03Icon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  AI_COACH_SESSIONS_SIDEBAR_QUERY_KEY,
  deleteCoachSession,
  fetchCoachSessionsPage,
  invalidateCoachSessionLists,
  patchCoachSession,
  type CoachSessionListItem,
} from "@/api/ai-coach";
import { Button } from "@/components/ui/button";
import { MobileSidePage } from "@/components/mobile-app/components/MobileSidePage";
import { cn } from "@/lib/utils";
import { CoachHistoryDialogs } from "./CoachHistoryDialogs";
import { CoachHistorySessionRow } from "./CoachHistorySessionRow";
import {
  excludeEmptyCoachHistorySessions,
  getCoachHistoryLineText,
  groupCoachSessionsByHistoryBuckets,
  groupCoachSessionsByRecentBuckets,
} from "./coach-history-list-model";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { CoachSearchDialog } from "./coach-search-dialog";
import {
  setCoachSidebarGroupOpen,
  useCollapsedCoachSidebarGroups,
} from "./coach-sidebar-group-preferences";
import { syncDeletedCoachSession } from "./coach-session-deletion";

const MOBILE_HISTORY_PAGE_TAKE = 30;

export function CoachSidebarHistoryList({
  activeSid,
  heading,
  onSelectSession,
  onSessionDeleted,
  onViewAll,
  onNewChat,
  onNestedOverlayOpenChange,
}: {
  activeSid: string;
  heading: ReactNode;
  onSelectSession: (sid: string) => void;
  onSessionDeleted: (sid: string) => void;
  onViewAll: () => void;
  onNewChat: () => void;
  onNestedOverlayOpenChange?: (open: boolean) => void;
}) {
  const sidebarT = useTranslations("sidebar");
  const t = useTranslations("AiCoachPage.history");
  const tCoach = useTranslations("AiCoachPage");
  const demoText = useGuestAccessText();
  const publicDemo = usePublicDemo();
  const queryClient = useQueryClient();
  const collapsedGroups = useCollapsedCoachSidebarGroups();
  const [editSession, setEditSession] = useState<CoachSessionListItem | null>(
    null,
  );
  const [editTitleValue, setEditTitleValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<CoachSessionListItem | null>(
    null,
  );

  useEffect(() => {
    if (editSession) {
      setEditTitleValue(getCoachHistoryLineText(editSession, ""));
    }
  }, [editSession]);

  const sidebarQuery = useQuery({
    queryKey: AI_COACH_SESSIONS_SIDEBAR_QUERY_KEY,
    queryFn: async () => {
      const page = await fetchCoachSessionsPage(0, 20);
      return page ?? { items: [], nextOffset: null };
    },
  });

  const sessions = excludeEmptyCoachHistorySessions(
    sidebarQuery.data?.items ?? [],
  );

  const [focused, setFocused] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [openContextMenuSid, setOpenContextMenuSid] = useState<string | null>(
    null,
  );
  const historyViewport = useRef<HTMLDivElement>(null);
  const historyEnd = useRef<HTMLDivElement>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const hasOpenNestedOverlay =
    searchOpen ||
    Boolean(editSession) ||
    Boolean(deleteTarget) ||
    openContextMenuSid !== null;

  useEffect(() => {
    onNestedOverlayOpenChange?.(hasOpenNestedOverlay);
  }, [hasOpenNestedOverlay, onNestedOverlayOpenChange]);

  useEffect(() => {
    return () => {
      onNestedOverlayOpenChange?.(false);
    };
  }, [onNestedOverlayOpenChange]);

  useEffect(() => {
    const viewport = historyViewport.current;
    const end = historyEnd.current;
    if (!viewport || !end || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      setHasMoreBelow(!entry.isIntersecting);
    }, { root: viewport, rootMargin: "0px 0px 1px", threshold: 1 });
    observer.observe(end);
    return () => observer.disconnect();
  }, []);

  const pinned = sessions.filter((session) => session.pinnedAt);
  const recent = sessions.filter(
    (session) => !session.pinnedAt && (!focused || session.id === activeSid),
  );
  const groups = [
    ...(pinned.length > 0
      ? [{ key: "pinned" as const, label: t("pinnedSection"), items: pinned }]
      : []),
    ...groupCoachSessionsByRecentBuckets(recent, {
      today: t("today"),
      yesterday: t("yesterday"),
      past: t("past"),
    }),
  ];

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
    onSuccess: (ok, sid) => {
      if (!ok) {
        toast.error(t("toastFailed"));
        return;
      }
      syncDeletedCoachSession(queryClient, sid);
      toast.success(t("toastDeleted"));
      setDeleteTarget(null);
      onSessionDeleted?.(sid);
    },
    onError: () => {
      toast.error(t("toastFailed"));
    },
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 px-2">
        <div className="min-w-0 flex-1">{heading}</div>
        <Button type="button" size="icon-compact" variant="ghost"
          className={cn("size-7 text-muted-foreground", focused && "bg-accent text-foreground")}
          aria-label={sidebarT("focusChats")} title={sidebarT("focusChats")}
          aria-pressed={focused} onClick={() => setFocused(!focused)}>
          <HugeIcon icon={FilterHorizontalIcon} aria-hidden="true" />
        </Button>
        <CoachSearchDialog
          open={searchOpen}
          onOpenChange={setSearchOpen}
          sessions={sessions}
          onSelectSession={onSelectSession}
          onNewChat={publicDemo.active ? undefined : onNewChat}
          trigger={(
            <Button type="button" size="icon-compact" variant="ghost"
              className="size-7 text-muted-foreground" aria-label={sidebarT("searchChats")}
              title={sidebarT("searchChats")}>
              <HugeIcon icon={Search01Icon} aria-hidden="true" />
            </Button>
          )}
        />
      </div>
      <div className="shrink-0 px-2 pb-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 w-full justify-start gap-2 px-2 text-body hover:bg-muted"
          onClick={onNewChat}
          disabled={publicDemo.active}
          title={publicDemo.active ? demoText("aiReadOnly") : undefined}
        >
          <HugeIcon icon={Add01Icon} aria-hidden="true" />
          {tCoach("actions.newChat")}
        </Button>
      </div>
      <div
        ref={historyViewport}
        data-scrollable-end={hasMoreBelow ? "true" : undefined}
        className="tl-scroll-shadow-bottom min-h-0 flex-1 overflow-auto overscroll-y-contain scroll-pb-4 px-2"
      >
        {sidebarQuery.isPending ? (
          <div className="flex justify-center py-4 text-muted-foreground">
            <HugeIcon
              icon={Loading03Icon}
              className="size-4 animate-spin"
              role="status"
              aria-label={sidebarT("loadingChats")}
            />
          </div>
        ) : groups.length === 0 ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            {focused ? sidebarT("focusChatsEmpty") : t("empty")}
          </p>
        ) : (
          <div className="space-y-1 pb-1" data-coach-recent-history>
            {groups.map(({ key, label, items }) => (
              <Collapsible
                key={key}
                open={!collapsedGroups.includes(key)}
                onOpenChange={(open) => setCoachSidebarGroupOpen(key, open)}
              >
                <CollapsibleTrigger className="group flex h-7 w-full items-center gap-2 rounded-control px-2 text-start text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <HugeIcon
                    icon={ArrowRight01Icon}
                    strokeWidth={1.85}
                    className="size-3 shrink-0 group-data-[state=open]:rotate-90"
                    aria-hidden="true"
                  />
                  <span className="truncate">{label}</span>
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-1">
                  {items.map((session) => (
                    <CoachHistorySessionRow
                      key={session.id}
                      activeSid={activeSid}
                      lineText={getCoachHistoryLineText(session, t("untitled"))}
                      menuLabel={t("menuMore")}
                      onDelete={() => setDeleteTarget(session)}
                      onEdit={() => setEditSession(session)}
                      onMenuOpenChange={(menuOpen) =>
                        setOpenContextMenuSid((current) =>
                          menuOpen
                            ? session.id
                            : current === session.id
                              ? null
                              : current,
                        )
                      }
                      onPinToggle={() => patchMutation.mutate({
                        sid: session.id,
                        body: { pinned: !session.pinnedAt },
                      })}
                      onSelect={() => onSelectSession(session.id)}
                      readOnly={publicDemo.active}
                      session={session}
                      t={t}
                    />
                  ))}
                </CollapsibleContent>
              </Collapsible>
            ))}
          </div>
        )}
        <div ref={historyEnd} className="h-px" aria-hidden="true" />
      </div>
      {sessions.length > 0 ? (
        <div
          className={cn(
            "relative z-10 shrink-0 px-2 py-1 transition-shadow duration-150",
            hasMoreBelow &&
              "shadow-[0_-6px_12px_-6px_hsl(var(--black)/0.14)] dark:shadow-[0_-6px_12px_-6px_hsl(var(--black)/0.4)]",
          )}
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-full justify-start gap-2 px-2 text-xs text-muted-foreground hover:bg-muted"
            onClick={onViewAll}
          >
            <HugeIcon icon={HistoryIcon} aria-hidden="true" />
            {t("viewAll")}
          </Button>
        </div>
      ) : null}
      <CoachHistoryDialogs
        deletePending={deleteMutation.isPending}
        deleteTarget={deleteTarget}
        editSession={editSession}
        editTitleValue={editTitleValue}
        onConfirmDelete={() => {
          if (!deleteTarget) return;
          void deleteMutation.mutateAsync(deleteTarget.id);
        }}
        onConfirmEdit={() => {
          if (!editSession) return;
          patchMutation.mutate({
            sid: editSession.id,
            body: { title: editTitleValue.trim() || null },
            closeEdit: true,
          });
        }}
        onDeleteOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        onEditOpenChange={(open) => {
          if (!open) setEditSession(null);
        }}
        onEditTitleValueChange={setEditTitleValue}
        t={t}
      />
    </div>
  );
}

function CoachMobileHistoryPanel({
  activeSid,
  onSelectSession,
  showHeader = true,
  enabled = true,
}: {
  activeSid: string;
  onSelectSession: (sid: string) => void;
  showHeader?: boolean;
  enabled?: boolean;
}) {
  const t = useTranslations("AiCoachPage.history");
  const locale = useLocale();
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const historyQuery = useInfiniteQuery({
    queryKey: [...AI_COACH_SESSIONS_SIDEBAR_QUERY_KEY, "mobile-full"],
    queryFn: async ({ pageParam }: { pageParam: number }) => {
      const page = await fetchCoachSessionsPage(
        pageParam,
        MOBILE_HISTORY_PAGE_TAKE,
      );
      return page ?? { items: [], nextOffset: null };
    },
    enabled,
    initialPageParam: 0,
    getNextPageParam: (last) =>
      last.nextOffset != null ? last.nextOffset : undefined,
  });

  const sessions = useMemo(
    () =>
      excludeEmptyCoachHistorySessions(
        historyQuery.data?.pages.flatMap((page) => page.items) ?? [],
      ),
    [historyQuery.data?.pages],
  );

  const rows = useMemo(
    () =>
      groupCoachSessionsByHistoryBuckets(sessions, {
        today: t("today"),
        yesterday: t("yesterday"),
        last7Days: t("last7Days"),
        last30Days: t("last30Days"),
        month: (date) =>
          new Intl.DateTimeFormat(locale, {
            year: "numeric",
            month: "long",
          }).format(date.toDate()),
      }),
    [locale, sessions, t],
  );

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (rows[index]?.kind === "header" ? 34 : 52),
    overscan: 8,
  });

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;

    const onScroll = () => {
      const nearBottom =
        element.scrollHeight - element.scrollTop - element.clientHeight < 240;
      if (
        nearBottom &&
        historyQuery.hasNextPage &&
        !historyQuery.isFetchingNextPage
      ) {
        void historyQuery.fetchNextPage();
      }
    };

    element.addEventListener("scroll", onScroll, { passive: true });
    return () => element.removeEventListener("scroll", onScroll);
  }, [historyQuery]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showHeader ? (
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 px-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-surface text-muted-foreground">
              <HugeIcon icon={HistoryIcon} className="size-4" aria-hidden="true" />
            </span>
            <div className="truncate text-body font-semibold tracking-tight text-foreground">
              {t("title")}
            </div>
          </div>
        </div>
      ) : null}

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain py-2"
      >
        {historyQuery.isPending ? (
          <div className="flex justify-center py-10 text-muted-foreground">
            <HugeIcon
              icon={Loading03Icon}
              className="size-5 animate-spin"
              aria-hidden="true"
            />
          </div>
        ) : sessions.length === 0 ? (
          <p className="px-3 py-6 text-sm text-muted-foreground">
            {t("empty")}
          </p>
        ) : (
          <div
            className="relative w-full"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const row = rows[virtualRow.index];
              if (!row) return null;

              if (row.kind === "header") {
                return (
                  <div
                    key={row.key}
                    className="absolute left-0 top-0 w-full px-3 pb-1 pt-3"
                    style={{ transform: `translateY(${virtualRow.start}px)` }}
                  >
                    <div className="text-mobile-caption pc:text-caption font-medium text-muted-foreground">
                      {row.label}
                    </div>
                  </div>
                );
              }

              const title = getCoachHistoryLineText(row.session, t("untitled"));
              const isActive = row.session.id === activeSid;

              return (
                <div
                  key={row.key}
                  className="absolute left-0 top-0 w-full py-1"
                  style={{ transform: `translateY(${virtualRow.start}px)` }}
                >
                  <button
                    type="button"
                    className={cn(
                      "relative flex h-12 w-full min-w-0 items-center rounded-control px-4 text-left text-sm leading-5 text-foreground transition-colors",
                      "before:absolute before:bottom-2 before:left-0 before:top-2 before:w-[3px] before:rounded-full before:bg-transparent",
                      "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isActive &&
                        "bg-nav-active font-medium text-nav-active-foreground before:bg-brand",
                    )}
                    onClick={() => onSelectSession(row.session.id)}
                    title={title}
                  >
                    <span className="truncate">{title}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {historyQuery.isFetchingNextPage ? (
          <div className="flex justify-center py-4 text-muted-foreground">
            <HugeIcon
              icon={Loading03Icon}
              className="size-4 animate-spin"
              aria-hidden="true"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function CoachHistoryMobileSheet({
  activeSid,
  onSelectSession,
  open,
  onOpenChange,
}: {
  activeSid: string;
  onSelectSession: (sid: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("AiCoachPage.history");

  const handleSelect = (sid: string) => {
    onSelectSession(sid);
    onOpenChange(false);
  };

  return (
    <MobileSidePage open={open} onOpenChange={onOpenChange} title={t("title")} contentClassName="p-0">
      {open ? (
        <CoachMobileHistoryPanel
          activeSid={activeSid}
          onSelectSession={handleSelect}
          showHeader={false}
          enabled={open}
        />
      ) : null}
    </MobileSidePage>
  );
}
