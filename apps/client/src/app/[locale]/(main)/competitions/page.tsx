"use client";

import { sectionHeaderClassName, sectionTitleSpacingClassName } from "@/components/ui/section-header";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Add01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Calendar03Icon,
  Location01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import {
  getCompetitionEvents,
  type CompetitionEvent,
  type CompetitionImportance,
} from "@/api/competition-events";
import { competitionImportanceGrade } from "@/components/calendar/calendar-schedule-model";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

const CompetitionEventDialog = dynamic(
  () =>
    import("@/components/competition/competition-event-dialog").then(
      (module) => module.CompetitionEventDialog,
    ),
  { ssr: false },
);

function importanceBadgeClassName(importance: CompetitionImportance) {
  if (importance === "CRITICAL") {
    return "bg-destructive-soft text-destructive";
  }
  if (importance === "HIGH") {
    return "bg-warning-soft text-warning";
  }
  return "bg-muted text-muted-foreground";
}

function localTodayYmd() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function CompetitionsPageContent() {
  const t = useTranslations("CompetitionEvents");
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentYear = new Date().getFullYear();
  const dateFallbackYear = (() => {
    const raw = (searchParams?.get("date") ?? searchParams?.get("from") ?? "").trim();
    return /^\d{4}-/.test(raw) ? Number(raw.slice(0, 4)) : NaN;
  })();
  const requestedYear = Number(searchParams?.get("year")) || dateFallbackYear;
  const year =
    Number.isInteger(requestedYear) &&
    requestedYear >= 1970 &&
    requestedYear <= 2200
      ? requestedYear
      : currentYear;
  const highlightedEventId = searchParams?.get("eventId")?.trim() || null;
  const highlightedButtonRef = useRef<HTMLButtonElement | null>(null);
  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<CompetitionEvent | null>(
    null,
  );
  useSetPageTitle(t("page.title"));

  const eventsQuery = useQuery({
    queryKey: queryKeys.competitionEvents.range(
      startDate,
      endDate,
      "ALL_WITH_CANCELLED",
    ),
    queryFn: async () => {
      const all = await getCompetitionEvents(startDate, endDate, undefined, {
        includeCancelled: true,
      });
      return [...all].sort((a, b) => a.startDate.localeCompare(b.startDate));
    },
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    placeholderData: keepPreviousData,
  });
  const events = eventsQuery.data ?? [];
  useEffect(() => {
    if (!highlightedEventId) return;
    if (!events.some((event) => event.id === highlightedEventId)) return;
    highlightedButtonRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "center",
    });
  }, [events, highlightedEventId]);
  const monthFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }),
    [locale],
  );
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "numeric",
        weekday: "short",
      }),
    [locale],
  );
  const numberFormatter = useMemo(
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
    [locale],
  );
  const grouped = useMemo(() => {
    const result = new Map<string, CompetitionEvent[]>();
    for (const event of events) {
      const key = event.startDate.slice(0, 7);
      const values = result.get(key) ?? [];
      values.push(event);
      result.set(key, values);
    }
    return [...result.entries()];
  }, [events]);

  const setYear = (nextYear: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("year", String(nextYear));
    router.replace(`/competitions?${params.toString()}`);
  };
  const openCreate = () => {
    setSelectedEvent(null);
    setDialogOpen(true);
  };

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col pb-8">
      <header className={cn("flex flex-wrap items-center justify-between gap-2 py-1", sectionTitleSpacingClassName)}>
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className="text-base font-semibold tracking-tight text-foreground">
            {t("page.title")}
          </h1>
          <div className="inline-flex items-center gap-1 rounded-control bg-surface p-1">
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t("page.previousYear")}
              onClick={() => setYear(year - 1)}
            >
              <HugeIcon icon={ArrowLeft01Icon} aria-hidden="true" className="size-3.5" />
            </Button>
            <span className="px-2 text-caption font-medium tabular-nums text-foreground">
              {t("page.yearLabel", { year })}
            </span>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t("page.nextYear")}
              onClick={() => setYear(year + 1)}
            >
              <HugeIcon icon={ArrowRight01Icon} aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
          <span className="text-mobile-caption text-muted-foreground pc:text-xs">
            {t("page.count", { count: events.length })}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button asChild size="sm" variant="ghost">
            <Link href="/calendar">
              <HugeIcon icon={Calendar03Icon} aria-hidden="true" className="size-3.5" />
              {t("page.openCalendar")}
            </Link>
          </Button>
          <Button type="button" size="sm" onClick={openCreate}>
            <HugeIcon icon={Add01Icon} aria-hidden="true" className="size-3.5" />
            {t("page.add")}
          </Button>
        </div>
      </header>

      <section
        className={
          eventsQuery.isPending || eventsQuery.isError || grouped.length === 0 ? "mt-3" : undefined
        }
      >
        {eventsQuery.isPending ? (
          <div
            aria-live="polite"
            className="rounded-surface bg-neutral-100 px-4 py-8 text-sm text-muted-foreground dark:bg-muted/45"
          >
            {t("page.loading")}
          </div>
        ) : eventsQuery.isError ? (
          <div
            role="alert"
            className="rounded-surface bg-destructive-soft px-4 py-8 text-body text-destructive"
          >
            {t("page.error")}
          </div>
        ) : grouped.length === 0 ? (
          <div className="rounded-surface bg-neutral-100 px-6 py-12 text-center dark:bg-muted/45">
            <h2 className="text-sm font-semibold text-foreground">{t("page.empty", { year })}</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {t("page.emptyDescription")}
            </p>
            <Button type="button" size="sm" variant="outline" className="mt-4" onClick={openCreate}>
              <HugeIcon icon={Add01Icon} aria-hidden="true" className="size-3.5" />
              {t("page.add")}
            </Button>
          </div>
        ) : (
          <div>
            {grouped.map(([month, monthEvents]) => {
              const monthDate = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1);
              return (
                <section key={month}>
                  <header className={`${sectionHeaderClassName} px-1`}>
                    <h3 className="text-mobile-caption font-medium text-muted-foreground pc:text-xs">
                      {monthFormatter.format(monthDate)}
                    </h3>
                  </header>
                  <div className="space-y-2">
                    {monthEvents.map((event) => {
                      const eventDate = new Date(`${event.startDate}T00:00:00`);
                      const isHighlighted = highlightedEventId === event.id;
                      return (
                        <button
                          key={event.id}
                          ref={isHighlighted ? highlightedButtonRef : undefined}
                          type="button"
                          aria-current={isHighlighted ? "true" : undefined}
                          data-highlighted-event={isHighlighted ? "true" : undefined}
                          onClick={() => {
                            setSelectedEvent(event);
                            setDialogOpen(true);
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-3 rounded-surface bg-neutral-100 px-4 py-3 text-left transition-colors hover:bg-neutral-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:bg-muted/45 dark:hover:bg-muted/70",
                            isHighlighted && "ring-2 ring-inset ring-ring bg-muted/80 dark:bg-muted/70",
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={cn(
                                  "truncate text-sm font-semibold text-foreground",
                                  event.status === "CANCELLED" &&
                                    "line-through text-muted-foreground",
                                )}
                              >
                                {event.title}
                              </span>
                              <span className="rounded-badge bg-muted px-2 py-1 text-caption font-medium text-muted-foreground">
                                {t(`status.${event.status}`)}
                              </span>
                              <span
                                className={cn(
                                  "rounded-badge px-2 py-1 text-caption font-medium",
                                  importanceBadgeClassName(event.importance),
                                )}
                              >
                                {competitionImportanceGrade(event.importance)}{" "}
                                {t(`importance.${event.importance}.label`)}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-mobile-caption text-muted-foreground pc:text-xs">
                              <span>{dateFormatter.format(eventDate)}</span>
                              <span>{t(`sports.${event.sportType}`)}</span>
                              {event.distanceMeters ? (
                                <span>{numberFormatter.format(event.distanceMeters / 1000)} km</span>
                              ) : null}
                              {event.location ? (
                                <span className="inline-flex min-w-0 items-center gap-1">
                                  <HugeIcon icon={Location01Icon} aria-hidden="true" className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{event.location}</span>
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <HugeIcon
                            icon={ArrowRight01Icon}
                            aria-hidden="true"
                            className="size-4 shrink-0 text-muted-foreground/70"
                          />
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </section>

      {dialogOpen ? (
        <CompetitionEventDialog
          open
          onOpenChange={setDialogOpen}
          event={selectedEvent}
          defaultDate={year === currentYear ? localTodayYmd() : `${year}-01-01`}
        />
      ) : null}
    </main>
  );
}

export default function CompetitionsPage() {
  return (
    <Suspense fallback={null}>
      <CompetitionsPageContent />
    </Suspense>
  );
}
