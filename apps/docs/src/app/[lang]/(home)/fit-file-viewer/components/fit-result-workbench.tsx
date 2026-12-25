"use client";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Table,
  TableBody,
  TableHeader,
  TableHead,
  TableRow,
  TableCell,
} from "@/components/ui/table";

import Link from "next/link";

import { ToolActionButton } from "@/components/ToolActionButton";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Database,
  Download,
  FileSearch,
  Loader2,
  Map as MapIcon,
  FolderOpen,
  Search,
} from "lucide-react";
import { ActivityIcon } from "@/components/icons/client-icons";
import { ToolTabsList } from "@/components/ToolTabsList";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { FitRoutePanel } from "./fit-route-panel";
import {
  sanitizeFitMessageGroup,
  toAnalyticsFitTab,
  trackFitViewerEvent,
  type FitEntrySource,
} from "@/lib/fit-viewer-telemetry";
import type { FitFileViewerPageMessages } from "../fit-view-copy";
import {
  activitySpeed,
  fitDisplayUnits,
  formatSemicircleCoordinate,
  metersPerSecondToKilometersPerHour,
  metersPerSecondToPaceSecondsPerKilometer,
} from "../fit-value-format";
import type {
  FitExportFormat,
  FitFieldDescriptor,
  FitMessage,
  FitMessageGroup,
  ChartLoader,
  FitPageResult,
  FitValue,
  FitViewModel,
} from "../fit-view-model";

const FitRecordChart = dynamic(
  () => import("./fit-record-chart").then((module) => module.FitRecordChart),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-80 animate-pulse rounded-card bg-surface motion-reduce:animate-none" />
    ),
  },
);

const MESSAGE_PAGE_SIZE = 100;

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function formatDuration(seconds: number | null, unknown: string) {
  if (seconds == null) return unknown;
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
    : `${minutes}:${String(secs).padStart(2, "0")}`;
}

function formatDistance(meters: number | null, unknown: string) {
  if (meters == null) return unknown;
  return meters >= 1000
    ? `${(meters / 1000).toFixed(2)} km`
    : `${Math.round(meters)} m`;
}

function formatDate(value: string | null, lang: string, unknown: string) {
  if (!value) return unknown;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang, {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(date);
}

function formatValue(
  value: FitValue | undefined,
  lang: string,
  field?: FitFieldDescriptor,
) {
  if (value == null) return "—";
  if (
    typeof value === "number" &&
    field?.units
      ?.split(" / ")
      .some((unit) => unit.toLocaleLowerCase() === "semicircles")
  ) {
    return formatSemicircleCoordinate(value, lang);
  }
  if (typeof value === "number")
    return new Intl.NumberFormat(lang).format(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "object") return JSON.stringify(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat(lang, {
        dateStyle: "short",
        timeStyle: "medium",
      }).format(date);
    }
  }
  return value;
}

function messageLabel(
  group: FitMessageGroup,
  resultsCopy: FitFileViewerPageMessages["results"],
) {
  return group.profileDefined ? group.label : resultsCopy.unprofiledMessage;
}

function fieldLabel(
  field: FitFieldDescriptor,
  resultsCopy: FitFileViewerPageMessages["results"],
) {
  if (field.label) return field.label + " · " + field.key;
  return field.source === "unknown" ? resultsCopy.unprofiledField : field.key;
}

function fieldUnits(field: FitFieldDescriptor) {
  return fitDisplayUnits(field.units, field.type);
}

function idLabel(value: number | null) {
  return value == null ? null : `#${value}`;
}

function formatIdentifierLabel(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const cleaned = value.trim();
  if (!cleaned) return null;
  const spaced = cleaned
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([a-zA-Z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-zA-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  const uppercaseAcronyms = new Set(["gps", "hr", "fit", "ant", "ble", "usb"]);
  return spaced
    .split(" ")
    .map((word) => {
      const lower = word.toLowerCase();
      if (uppercaseAcronyms.has(lower)) return lower.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

function formatSportDisplay(
  sport: string | null,
  subSport: string | null,
  fallback: string,
): string {
  const s = formatIdentifierLabel(sport);
  const sub = formatIdentifierLabel(subSport);
  if (
    s &&
    sub &&
    sub.toLowerCase() !== "generic" &&
    sub.toLowerCase() !== s.toLowerCase()
  ) {
    if (s.toLowerCase() === "running" && sub.toLowerCase() === "trail") {
      return "Trail Running";
    }
    if (s.toLowerCase() === "cycling" && sub.toLowerCase() === "mountain") {
      return "Mountain Cycling";
    }
    return `${s} · ${sub}`;
  }
  return s ?? sub ?? fallback;
}

function formatPaceDisplay(speedMps: number): string {
  const secPerKm = metersPerSecondToPaceSecondsPerKilometer(speedMps);
  if (secPerKm === undefined || !Number.isFinite(secPerKm)) return "—";
  const rounded = Math.round(secPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, "0")} /km`;
}

function DetailRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 rounded-compact px-3 py-2 text-body odd:bg-surface md:odd:bg-transparent md:[&:nth-child(4n+1)]:bg-surface md:[&:nth-child(4n+2)]:bg-surface sm:dark:odd:bg-surface-strong/60 md:dark:odd:bg-transparent md:dark:[&:nth-child(4n+1)]:bg-surface-strong/60 md:dark:[&:nth-child(4n+2)]:bg-surface-strong/60">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "min-w-0 [overflow-wrap:anywhere] text-right text-caption font-medium tabular-nums text-foreground",
          mono && "font-mono",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function MessageTable({
  result,
  lang,
  noRows,
  caption,
  csvButton,
  copy,
}: {
  result: FitPageResult | null;
  lang: string;
  noRows: string;
  caption: string;
  csvButton: React.ReactNode;
  copy: FitFileViewerPageMessages["results"];
}) {
  if (!result || result.rows.length === 0) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center border-y border-divider bg-card px-6 py-10 text-center text-body text-muted-foreground">
        {noRows}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-y border-divider [&>[data-slot=table-container]]:h-full [&>[data-slot=table-container]]:min-h-0 [&>[data-slot=table-container]]:flex-1 [&>[data-slot=table-container]]:overflow-auto [&>[data-slot=table-container]]:focus-visible:outline-foreground/40">
      <Table
        scrollLabel={caption}
        className="w-max min-w-full border-separate border-spacing-0 text-left text-caption"
      >
        <caption className="sr-only">{caption}</caption>
        <TableHeader className="sticky top-0 z-20 bg-surface text-foreground">
          <TableRow className="border-0 hover:bg-transparent">
            <TableHead
              scope="col"
              className="sticky left-0 z-30 min-w-9 border-b border-r border-divider bg-surface px-2 py-2 text-right font-mono font-semibold text-muted-foreground sm:min-w-[3.25rem] sm:px-4"
            >
              #
            </TableHead>
            {result.fields.map((field, fieldIndex) => {
              const units = fieldUnits(field);
              const unknownId =
                field.source === "unknown" ? idLabel(field.number) : null;
              const suffix = [unknownId, units].filter(Boolean).join(" · ");
              const isLastField = fieldIndex === result.fields.length - 1;
              return (
                <TableHead
                  key={field.key}
                  data-field={field.key}
                  scope="col"
                  className={cn(
                    "whitespace-nowrap border-b border-divider bg-surface px-3 py-2 font-mono font-semibold sm:min-w-[7.5rem] sm:px-4",
                    isLastField && "pr-4 sm:pr-5",
                  )}
                >
                  <span className="inline-flex items-baseline gap-2">
                    <span className="text-foreground">
                      {fieldLabel(field, copy)}
                    </span>
                    {suffix ? (
                      <span className="text-caption font-normal text-muted-foreground">
                        {suffix}
                      </span>
                    ) : null}
                  </span>
                </TableHead>
              );
            })}
            <TableHead
              scope="col"
              className="sticky right-0 z-30 w-12 min-w-12 border-b border-l border-divider bg-surface px-1 py-1 text-center before:pointer-events-none before:absolute before:inset-y-0 before:-left-4 before:w-4 before:bg-gradient-to-r before:from-transparent before:to-surface"
            >
              {csvButton}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {result.rows.map((row: FitMessage, rowIndex) => (
            <TableRow
              key={`${result.page}-${rowIndex}`}
              className="group border-0 align-top transition-colors bg-card hover:bg-muted"
            >
              <TableHead
                scope="row"
                className="sticky left-0 z-10 min-w-9 border-b border-r border-divider bg-card px-2 py-2 text-right font-mono font-normal tabular-nums text-muted-foreground group-hover:bg-muted sm:min-w-[3.25rem] sm:px-4"
              >
                {(result.page - 1) * result.pageSize + rowIndex + 1}
              </TableHead>
              {result.fields.map((field, fieldIndex) => {
                const rawVal = row[field.key];
                const isComplex = rawVal !== null && typeof rawVal === "object";
                const isLastField = fieldIndex === result.fields.length - 1;
                return (
                  <TableCell
                    key={field.key}
                    className={cn(
                      "border-b border-divider bg-card px-3 py-2 font-mono tabular-nums text-foreground group-hover:bg-muted sm:px-4",
                      isComplex ? "max-w-72" : "whitespace-nowrap",
                      isLastField && "pr-4 sm:pr-5",
                    )}
                  >
                    <span
                      className={cn(
                        "block",
                        isComplex
                          ? "max-h-24 overflow-auto whitespace-pre-wrap break-all"
                          : "whitespace-nowrap",
                      )}
                    >
                      {formatValue(rawVal, lang, field)}
                    </span>
                  </TableCell>
                );
              })}
              <TableCell
                aria-hidden="true"
                className="sticky right-0 z-10 w-12 min-w-12 border-b border-l border-divider bg-card p-0 group-hover:bg-muted before:pointer-events-none before:absolute before:inset-y-0 before:-left-4 before:w-4 before:bg-gradient-to-r before:from-transparent before:to-card group-hover:before:to-muted"
              />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function MessageGroupButton({
  group,
  active,
  lang,
  copy,
  includeUnknownData,
}: {
  group: FitMessageGroup;
  active: boolean;
  lang: string;
  copy: FitFileViewerPageMessages["results"];
  includeUnknownData: boolean;
}) {
  const previewFields = group.fields.filter(
    (field) => includeUnknownData || field.source !== "unknown",
  );
  return (
    <ToggleGroupItem
      value={group.key}
      id={`fit-message-group-${group.key}`}
      className={cn(
        "relative flex h-auto w-full flex-col items-stretch justify-center gap-1 rounded-control py-2 pr-3 pl-4 text-left text-caption leading-4 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-foreground/35",
        active
          ? "data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-card dark:data-[state=on]:bg-nav-active dark:data-[state=on]:text-nav-active-foreground before:pointer-events-none before:absolute before:inset-y-2 before:left-1 before:w-1 before:rounded-full before:bg-foreground"
          : "text-foreground/85 hover:bg-card/60 hover:text-foreground dark:hover:bg-card/70",
      )}
    >
      <span className="flex h-6 items-center justify-between gap-2">
        <span className="flex min-w-0 items-baseline gap-2">
          <span
            className={cn(
              "truncate font-mono text-caption leading-4",
              active ? "font-semibold text-foreground" : "font-medium",
            )}
          >
            {messageLabel(group, copy)}
          </span>
          {group.messageNumber != null ? (
            <span className="shrink-0 font-mono text-caption font-normal leading-4 text-muted-foreground">
              {idLabel(group.messageNumber)}
            </span>
          ) : null}
        </span>
        <Badge
          variant="secondary"
          className={cn(
            "py-1 font-mono leading-4 tabular-nums",
            active
              ? "bg-muted font-semibold text-foreground dark:bg-surface-pressed"
              : "bg-muted/70 text-muted-foreground dark:bg-card",
          )}
        >
          {new Intl.NumberFormat(lang).format(group.count)}
        </Badge>
      </span>
      <span className="block h-4 truncate font-mono text-caption font-normal leading-4 text-muted-foreground">
        {previewFields
          .slice(0, 5)
          .map((field) =>
            field.source === "unknown" ? idLabel(field.number) : field.key,
          )
          .filter(Boolean)
          .join(" · ")}
      </span>
    </ToggleGroupItem>
  );
}

function FitMessageBrowser({
  groups,
  lang,
  copy,
  loadRows,
  exportCsv,
  isExporting,
  active,
  profileVersion,
  requestedGroupKey,
  requestedGroupSeq,
  entrySource = "inspect_file",
}: {
  groups: FitMessageGroup[];
  lang: string;
  copy: FitFileViewerPageMessages;
  loadRows: (
    groupKey: string,
    query: string,
    page: number,
    pageSize: number,
    includeUnknownData: boolean,
  ) => Promise<FitPageResult>;
  exportCsv: (groupKey: string, invoker: HTMLElement) => Promise<void>;
  isExporting: boolean;
  active: boolean;
  profileVersion: string;
  requestedGroupKey?: string | null;
  requestedGroupSeq?: number;
  entrySource?: FitEntrySource;
}) {
  const r = copy.results;
  const standardGroups = useMemo(
    () => groups.filter((group) => group.profileDefined),
    [groups],
  );
  const hasUnknownData = groups.some(
    (g) => !g.profileDefined || g.fields.some((f) => f.source === "unknown"),
  );
  const [includeUnknownData, setIncludeUnknownData] = useState(hasUnknownData);
  const visibleGroups = includeUnknownData ? groups : standardGroups;
  const [activeGroupKey, setActiveGroupKey] = useState(
    visibleGroups[0]?.key ?? "",
  );
  const [appliedRequestSeq, setAppliedRequestSeq] = useState(0);
  const [groupQuery, setGroupQuery] = useState("");
  const [searchEdited, setSearchEdited] = useState(false);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<FitPageResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (
    requestedGroupKey &&
    requestedGroupSeq &&
    requestedGroupSeq !== appliedRequestSeq
  ) {
    setAppliedRequestSeq(requestedGroupSeq);
    if (!groups.find((g) => g.key === requestedGroupKey)?.profileDefined) {
      setIncludeUnknownData(true);
    }
    setActiveGroupKey(requestedGroupKey);
    setSearchEdited(false);
    setGroupQuery("");
    setPage(1);
    setResult(null);
    setError(null);
    setIsLoading(true);
  }

  const activeGroup =
    visibleGroups.find((group) => group.key === activeGroupKey) ??
    visibleGroups[0];
  const filteredGroups = useMemo(() => {
    const normalized = groupQuery.trim().toLocaleLowerCase();
    if (!normalized) return visibleGroups;
    return visibleGroups.filter((group) => {
      const fields = group.fields
        .filter((field) => includeUnknownData || field.source !== "unknown")
        .map(
          (field) =>
            `${field.key} ${field.label ?? ""} ${idLabel(field.number) ?? ""}`,
        )
        .join(" ");
      return `${group.key} ${group.label} ${messageLabel(group, r)} ${idLabel(group.messageNumber) ?? ""} ${fields}`
        .toLocaleLowerCase()
        .includes(normalized);
    });
  }, [groupQuery, includeUnknownData, r, visibleGroups]);

  useEffect(() => {
    if (!active || !activeGroup) return;
    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const nextResult = await loadRows(
          activeGroup.key,
          "",
          page,
          MESSAGE_PAGE_SIZE,
          includeUnknownData,
        );
        if (!cancelled) setResult(nextResult);
      } catch {
        if (!cancelled) setError(copy.errors.parse);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void load();

    return () => {
      cancelled = true;
    };
  }, [
    active,
    activeGroup,
    copy.errors.parse,
    includeUnknownData,
    loadRows,
    page,
  ]);

  useEffect(() => {
    if (!searchEdited) return;
    const timer = window.setTimeout(() => {
      setSearchEdited(false);
      trackFitViewerEvent("tool_ui_interacted", {
        lang,
        locale: lang,
        entry_source: entrySource,
        tab: "fit_messages",
        interaction_type: "message_group_searched",
        has_matches: filteredGroups.length > 0,
        search_cleared: groupQuery.trim().length === 0,
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [entrySource, filteredGroups.length, groupQuery, lang, searchEdited]);

  if (!activeGroup) return null;

  const selectGroup = (groupKey: string) => {
    if (activeGroup?.key === groupKey && page === 1) return;
    const target = groups.find((group) => group.key === groupKey);
    trackFitViewerEvent("tool_ui_interacted", {
      lang,
      locale: lang,
      entry_source: entrySource,
      tab: "fit_messages",
      interaction_type: "message_group_selected",
      message_group: sanitizeFitMessageGroup(
        groupKey,
        target?.profileDefined ?? false,
      ),
    });
    setActiveGroupKey(groupKey);
    setPage(1);
    setResult(null);
    setError(null);
    setIsLoading(true);
  };
  const toggleUnknownData = () => {
    const nextValue = !includeUnknownData;
    trackFitViewerEvent("tool_ui_interacted", {
      lang,
      locale: lang,
      entry_source: entrySource,
      tab: "fit_messages",
      interaction_type: "unknown_fields_toggled",
      state: nextValue ? "shown" : "hidden",
    });
    setIncludeUnknownData(nextValue);
    setSearchEdited(false);
    setGroupQuery("");
    if (
      !nextValue &&
      !standardGroups.some((group) => group.key === activeGroupKey)
    ) {
      setActiveGroupKey(standardGroups[0]?.key ?? "");
    }
    setPage(1);
    setResult(null);
    setError(null);
    setIsLoading(true);
  };
  const currentResult =
    result?.group === activeGroup.key && result.page === page ? result : null;
  const showLoading = isLoading || (!currentResult && !error);
  const pageCount = currentResult
    ? Math.max(1, Math.ceil(currentResult.total / currentResult.pageSize))
    : 1;
  const pageLabel = r.page
    .replace("{page}", new Intl.NumberFormat(lang).format(page))
    .replace("{pages}", new Intl.NumberFormat(lang).format(pageCount));

  return (
    <div className="flex h-[clamp(24rem,calc(100dvh-13rem),36rem)] flex-col overflow-hidden bg-surface sm:rounded-card lg:h-[clamp(26rem,calc(100dvh-15rem),38rem)]">
      {hasUnknownData && standardGroups.length > 0 && (
        <div className="flex shrink-0 flex-col gap-2 border-b border-divider bg-surface px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <div className="text-body font-semibold text-foreground">
              {includeUnknownData ? r.rawView : r.standardView}
            </div>
            <p className="mt-0 text-caption text-muted-foreground">
              {(includeUnknownData
                ? r.rawViewDetail
                : r.standardViewDetail
              ).replace("{version}", profileVersion)}
            </p>
          </div>
          <Button
            variant="ghost"
            type="button"
            aria-pressed={includeUnknownData}
            onClick={toggleUnknownData}
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-control bg-card px-4 text-caption font-semibold text-foreground shadow-card transition-colors hover:bg-muted focus-visible:border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/35"
          >
            {includeUnknownData ? r.hideUnprofiled : r.showUnprofiled}
          </Button>
        </div>
      )}
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="hidden min-h-0 bg-surface lg:flex lg:flex-col lg:border-r lg:border-divider">
          <div className="shrink-0 p-3">
            <label className="relative block">
              <span className="sr-only">{r.messageType}</span>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                name="fit-message-group-search"
                autoComplete="off"
                value={groupQuery}
                onChange={(event) => {
                  setSearchEdited(true);
                  setGroupQuery(event.target.value);
                }}
                placeholder={r.messageType}
                className="h-9 w-full rounded-control border-0 bg-card pl-9 pr-3 text-body text-foreground placeholder:text-muted-foreground outline-none transition focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-foreground/35"
              />
            </label>
          </div>
          <ToggleGroup
            type="single"
            orientation="vertical"
            spacing={1}
            value={activeGroup.key}
            onValueChange={(key) => {
              if (key) selectGroup(key);
            }}
            aria-label={r.messageType}
            className="min-h-0 w-full flex-1 flex-col items-stretch justify-start gap-1 overflow-y-auto px-2 pb-3"
          >
            {filteredGroups.length > 0 ? (
              filteredGroups.map((group) => (
                <MessageGroupButton
                  key={group.key}
                  group={group}
                  active={group.key === activeGroup.key}
                  lang={lang}
                  copy={r}
                  includeUnknownData={includeUnknownData}
                />
              ))
            ) : (
              <div className="grid min-h-36 place-items-center px-4 text-center text-caption text-muted-foreground">
                {r.noRows}
              </div>
            )}
          </ToggleGroup>
        </div>

        <section className="flex min-h-0 min-w-0 flex-col bg-card">
          <div className="shrink-0 px-3 py-2 lg:hidden">
            <label htmlFor="fit-message-group-select" className="sr-only">
              {r.messageType}
            </label>
            <Select value={activeGroup.key} onValueChange={selectGroup}>
              <SelectTrigger
                id="fit-message-group-select"
                className="w-full max-w-xs font-mono focus-visible:ring-foreground/35 pointer-coarse:min-h-11"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent
                collisionPadding={8}
                className="max-w-[calc(100vw-1rem)]"
              >
                <SelectGroup>
                  {visibleGroups.map((group) => (
                    <SelectItem
                      className="pointer-coarse:min-h-11"
                      key={group.key}
                      value={group.key}
                    >
                      {messageLabel(group, r)}
                      {!group.profileDefined && group.messageNumber != null
                        ? ` ${idLabel(group.messageNumber)}`
                        : ""}{" "}
                      · {new Intl.NumberFormat(lang).format(group.count)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          {error ? (
            <Alert className="shrink-0 border-0 bg-destructive-soft px-5 py-3 text-body text-destructive">
              {error}
            </Alert>
          ) : null}

          {showLoading ? (
            <div
              className="min-h-0 flex-1 space-y-2 overflow-hidden border-y border-divider px-4 py-5"
              aria-live="polite"
            >
              <span className="sr-only">{copy.buttons.inspecting}</span>
              {Array.from({ length: 8 }, (_, index) => (
                <Skeleton
                  key={index}
                  aria-hidden="true"
                  className="h-9 animate-pulse rounded-control bg-surface motion-reduce:animate-none"
                />
              ))}
            </div>
          ) : error ? (
            <div className="min-h-0 flex-1" />
          ) : (
            <MessageTable
              result={currentResult}
              lang={lang}
              noRows={r.noRows}
              caption={`${messageLabel(activeGroup, r)} · ${pageLabel}`}
              csvButton={
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="hover:bg-surface-pressed focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 pointer-coarse:size-11"
                        aria-label={copy.buttons.exportCsv}
                        disabled={isExporting || !activeGroup.fields.length}
                        aria-busy={isExporting}
                        onClick={(event) =>
                          exportCsv(activeGroup.key, event.currentTarget)
                        }
                      >
                        {isExporting ? (
                          <Loader2
                            aria-hidden="true"
                            className="animate-spin motion-reduce:animate-none"
                          />
                        ) : (
                          <Download aria-hidden="true" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent collisionPadding={8}>
                      {copy.buttons.exportCsv}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              }
              copy={r}
            />
          )}

          <div className="flex h-14 shrink-0 items-center justify-between gap-2 px-3 text-caption text-muted-foreground sm:gap-3 sm:px-5">
            {currentResult && !showLoading ? (
              <>
                <span className="min-w-0 truncate tabular-nums">
                  {r.showing
                    .replace(
                      "{shown}",
                      new Intl.NumberFormat(lang).format(
                        currentResult.rows.length,
                      ),
                    )
                    .replace(
                      "{total}",
                      new Intl.NumberFormat(lang).format(currentResult.total),
                    )}
                </span>
                <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                  <Button
                    variant="ghost"
                    type="button"
                    disabled={page <= 1}
                    onClick={() => {
                      trackFitViewerEvent("tool_ui_interacted", {
                        lang,
                        locale: lang,
                        entry_source: entrySource,
                        tab: "fit_messages",
                        interaction_type: "message_page_changed",
                        direction: "prev",
                        message_group: sanitizeFitMessageGroup(
                          activeGroup.key,
                          activeGroup.profileDefined,
                        ),
                      });
                      setError(null);
                      setIsLoading(true);
                      setPage((current) => Math.max(1, current - 1));
                    }}
                    aria-label={r.page
                      .replace("{page}", String(Math.max(1, page - 1)))
                      .replace("{pages}", String(pageCount))}
                    size="icon-lg"
                    className="bg-surface focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 pointer-coarse:size-10"
                  >
                    <ChevronLeft aria-hidden="true" className="size-4" />
                  </Button>
                  <span className="min-w-16 text-center font-mono text-caption whitespace-nowrap tabular-nums text-muted-foreground sm:min-w-24">
                    {pageLabel}
                  </span>
                  <Button
                    variant="ghost"
                    type="button"
                    disabled={page >= pageCount}
                    onClick={() => {
                      trackFitViewerEvent("tool_ui_interacted", {
                        lang,
                        locale: lang,
                        entry_source: entrySource,
                        tab: "fit_messages",
                        interaction_type: "message_page_changed",
                        direction: "next",
                        message_group: sanitizeFitMessageGroup(
                          activeGroup.key,
                          activeGroup.profileDefined,
                        ),
                      });
                      setError(null);
                      setIsLoading(true);
                      setPage((current) => Math.min(pageCount, current + 1));
                    }}
                    aria-label={r.page
                      .replace("{page}", String(Math.min(pageCount, page + 1)))
                      .replace("{pages}", String(pageCount))}
                    size="icon-lg"
                    className="bg-surface focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 pointer-coarse:size-10"
                  >
                    <ChevronRight aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              </>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}

function Overview({
  model,
  lang,
  copy,
  onSelectMessageGroup,
  entrySource = "inspect_file",
}: {
  model: FitViewModel;
  lang: string;
  copy: FitFileViewerPageMessages;
  onSelectMessageGroup: (groupKey: string) => void;
  entrySource?: FitEntrySource;
}) {
  const prevOpenRef = useRef<string[]>([]);
  const r = copy.results;
  const unknown = r.unknown;
  const numFmt = useMemo(() => new Intl.NumberFormat(lang), [lang]);
  const { identity, summary, diagnostics, header } = model;
  const v = copy.viewer;
  const sport =
    identity.sport === "running" && identity.subSport === "trail"
      ? v.trail
      : (!identity.subSport || identity.subSport === "generic") &&
          (identity.sport === "running" || identity.sport === "cycling")
        ? v[identity.sport]
        : formatSportDisplay(
            identity.sport,
            identity.subSport,
            formatIdentifierLabel(identity.type) ?? unknown,
          );
  const speed = activitySpeed(summary);
  const displaySpeed = identity.sport === "cycling";
  const stats = [
    [r.distance, formatDistance(summary.distanceMeters, "—")],
    [
      summary.timerSeconds != null ? v.timer : r.elapsed,
      formatDuration(summary.timerSeconds ?? summary.elapsedSeconds, "—"),
    ],
    [
      v.ascent,
      summary.totalAscentMeters == null
        ? "—"
        : numFmt.format(summary.totalAscentMeters) + " m",
    ],
    [
      displaySpeed ? r.speedMetric : v.avgPace,
      speed == null
        ? "—"
        : displaySpeed
          ? metersPerSecondToKilometersPerHour(speed).toFixed(1) + " km/h"
          : formatPaceDisplay(speed),
    ],
  ];
  const details = [
    [r.file, model.fileName],
    [r.type, formatIdentifierLabel(identity.type)],
    [r.manufacturer, formatIdentifierLabel(identity.manufacturer)],
    [r.product, formatIdentifierLabel(identity.product)],
    [
      r.created,
      identity.createdAt && formatDate(identity.createdAt, lang, unknown),
    ],
    [r.laps, numFmt.format(summary.laps)],
    [r.records, numFmt.format(summary.records)],
    [r.signature, header.signature],
    [r.protocol, header.protocolVersion + " / " + header.profileVersion],
    [r.definitions, numFmt.format(diagnostics.definitionCount)],
    [r.developerFields, numFmt.format(diagnostics.developerFieldCount)],
    [r.sdk, diagnostics.decodedWith + " " + diagnostics.sdkProfileVersion],
    [r.decoderErrors, numFmt.format(diagnostics.decoderErrors.length)],
  ];
  const secondary = [
    [
      r.elapsed,
      summary.timerSeconds != null &&
      summary.elapsedSeconds != null &&
      summary.elapsedSeconds !== summary.timerSeconds
        ? formatDuration(summary.elapsedSeconds, unknown)
        : null,
    ],
    [
      r.heartRate,
      summary.averageHeartRate != null || summary.maxHeartRate != null
        ? (summary.averageHeartRate ?? "—") +
          " / " +
          (summary.maxHeartRate ?? "—") +
          " bpm"
        : null,
    ],
    [
      r.power,
      summary.averagePower != null || summary.maxPower != null
        ? (summary.averagePower ?? "—") +
          " / " +
          (summary.maxPower ?? "—") +
          " W"
        : null,
    ],
    [
      v.maxElevation,
      model.visualization.trends.some((p) => p.altitudeM != null)
        ? numFmt.format(
            Math.max(
              ...model.visualization.trends.map(
                (p) => p.altitudeM ?? -Infinity,
              ),
            ),
          ) + " m"
        : null,
    ],
  ];
  return (
    <div className="space-y-4 py-1 sm:space-y-5">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h3 className="text-title font-semibold text-foreground">{sport}</h3>
        {summary.startedAt && (
          <time
            dateTime={summary.startedAt}
            className="text-body tabular-nums text-muted-foreground"
          >
            {formatDate(summary.startedAt, lang, unknown)}
          </time>
        )}
      </div>
      <div className="overflow-hidden rounded-card bg-card shadow-card sm:bg-surface sm:shadow-none sm:dark:bg-surface-strong">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-4 px-4 py-4 sm:gap-4 sm:px-5 sm:py-5 md:grid-cols-4">
          {stats.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-caption font-medium text-muted-foreground">
                {label}
              </dt>
              <dd className="mt-1 text-[clamp(1.25rem,5vw,2rem)] font-semibold leading-tight tracking-tight tabular-nums [overflow-wrap:anywhere] md:text-2xl lg:text-3xl">
                {value.split(" ")[0]}{" "}
                <span className="text-base font-medium tracking-normal text-muted-foreground">
                  {value.split(" ").slice(1).join(" ")}
                </span>
              </dd>
            </div>
          ))}
        </dl>
        <dl className="flex flex-wrap gap-x-4 gap-y-2 border-t border-divider px-4 py-3 empty:hidden sm:gap-x-8 sm:px-5">
          {secondary.map(
            ([label, value]) =>
              value && (
                <div
                  key={label}
                  className="flex flex-wrap items-baseline gap-x-2 text-caption"
                >
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium tabular-nums text-foreground">
                    {value}
                  </dd>
                </div>
              ),
          )}
        </dl>
      </div>
      <Accordion
        type="multiple"
        className="text-body"
        onValueChange={(nextValues) => {
          const previous = prevOpenRef.current;
          prevOpenRef.current = nextValues;
          for (const key of ["details", "messages"] as const) {
            const wasOpen = previous.includes(key);
            const isOpen = nextValues.includes(key);
            if (wasOpen !== isOpen) {
              trackFitViewerEvent("tool_ui_interacted", {
                lang,
                locale: lang,
                entry_source: entrySource,
                tab: "overview",
                interaction_type:
                  key === "details"
                    ? "overview_details_toggled"
                    : "overview_messages_toggled",
                state: isOpen ? "expanded" : "collapsed",
              });
            }
          }
        }}
      >
        <AccordionItem value="details">
          <AccordionTrigger className="items-center gap-2 px-2 py-3 font-medium hover:bg-surface focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 sm:dark:hover:bg-surface-strong">
            {v.details}
          </AccordionTrigger>
          <AccordionContent>
            <dl className="grid gap-x-3 md:grid-cols-2">
              {details.map(
                ([label, value]) =>
                  value &&
                  label && (
                    <DetailRow key={label} label={label} value={value} />
                  ),
              )}
            </dl>
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="messages">
          <AccordionTrigger className="items-center gap-2 px-2 py-3 font-medium hover:bg-surface focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 sm:dark:hover:bg-surface-strong">
            {r.messages}{" "}
            <span className="mr-auto tabular-nums text-muted-foreground">
              {numFmt.format(diagnostics.totalMessages)}
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="grid gap-1 rounded-card bg-card p-2 shadow-card sm:grid-cols-2 sm:bg-surface sm:shadow-none sm:dark:bg-surface-strong lg:grid-cols-3">
              {model.groups.map((g) => (
                <Button
                  variant="ghost"
                  key={g.key}
                  type="button"
                  onClick={() => onSelectMessageGroup(g.key)}
                  className="flex h-auto min-h-10 min-w-0 items-center gap-2 rounded-control px-2 text-left whitespace-normal hover:bg-surface focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 sm:hover:bg-card sm:hover:shadow-card sm:dark:hover:bg-muted pointer-coarse:min-h-11"
                >
                  {messageLabel(g, r)}{" "}
                  {!g.profileDefined && idLabel(g.messageNumber)}{" "}
                  <span className="ml-auto tabular-nums text-muted-foreground">
                    {numFmt.format(g.count)}
                  </span>
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}

export function FitResultWorkbench({
  model,
  lang,
  copy,
  isExporting,
  loadChart,
  loadRows,
  exportFile,
  onChoose,
  feedback,
  initialTab = "overview",
  entrySource = "inspect_file",
  fileVersion = 0,
  claimOnce,
}: {
  model: FitViewModel;
  lang: string;
  copy: FitFileViewerPageMessages;
  isExporting: boolean;
  loadChart: ChartLoader;
  loadRows: (
    groupKey: string,
    query: string,
    page: number,
    pageSize: number,
    includeUnknownData: boolean,
  ) => Promise<FitPageResult>;
  exportFile: (
    format: FitExportFormat,
    invoker: HTMLElement,
    group?: string,
    scope?: "toolbar_menu" | "message_group_header",
  ) => Promise<void>;
  onChoose: () => void;
  feedback: React.ReactNode;
  initialTab?: "overview" | "map" | "chart" | "messages";
  entrySource?: FitEntrySource;
  fileVersion?: number;
  claimOnce?: (key: string) => boolean;
}) {
  const r = copy.results;
  const passed =
    model.diagnostics.integrityPassed &&
    model.diagnostics.decoderErrors.length === 0;
  const csvGroup =
    model.groups.find((g) => g.key === "recordMesgs" && g.fields.length) ??
    model.groups.find((g) => g.fields.length);
  const formats: FitExportFormat[] = ["json"];
  if (csvGroup) formats.push("csv");
  if (model.formats.tcx) formats.push("tcx");
  if (model.formats.gpx) formats.push("gpx");
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [messageGroupRequest, setMessageGroupRequest] = useState<{
    key: string;
    seq: number;
  } | null>(null);
  const exportTrigger = useRef<HTMLButtonElement>(null);
  const workbenchRef = useRef<HTMLElement>(null);

  const normalizeTab = (tab: string) =>
    toAnalyticsFitTab(
      tab === "map" || tab === "chart" || tab === "messages" ? tab : "overview",
    );

  const handleTabChange = (nextTab: string) => {
    if (nextTab === activeTab) return;
    trackFitViewerEvent("tool_ui_interacted", {
      lang,
      locale: lang,
      entry_source: entrySource,
      interaction_type: "tab_viewed",
      open_mode: "manual",
      previous_tab: normalizeTab(activeTab),
      tab: normalizeTab(nextTab),
    });
    setActiveTab(nextTab);
  };

  const handleOpenMessageGroup = (groupKey: string) => {
    const target = model.groups.find((g) => g.key === groupKey);
    trackFitViewerEvent("tool_ui_interacted", {
      lang,
      locale: lang,
      entry_source: entrySource,
      tab: "overview",
      interaction_type: "overview_group_jump",
      message_group: sanitizeFitMessageGroup(
        groupKey,
        target?.profileDefined ?? false,
      ),
    });
    if (activeTab !== "messages") {
      trackFitViewerEvent("tool_ui_interacted", {
        lang,
        locale: lang,
        entry_source: entrySource,
        interaction_type: "tab_viewed",
        open_mode: "manual",
        previous_tab: normalizeTab(activeTab),
        tab: "fit_messages",
      });
    }
    setMessageGroupRequest((prev) => ({
      key: groupKey,
      seq: (prev?.seq ?? 0) + 1,
    }));
    setActiveTab("messages");
  };

  useEffect(() => {
    workbenchRef.current?.focus();
  }, []);

  useEffect(() => {
    if (claimOnce && !claimOnce(`initial-tab:${fileVersion}`)) return;
    trackFitViewerEvent("tool_ui_interacted", {
      lang,
      locale: lang,
      entry_source: entrySource,
      interaction_type: "tab_viewed",
      open_mode: "auto",
      tab: toAnalyticsFitTab(initialTab),
    });
  }, [claimOnce, entrySource, fileVersion, initialTab, lang]);

  useEffect(() => {
    if (passed) return;
    if (claimOnce && !claimOnce(`integrity-banner:${fileVersion}`)) return;
    trackFitViewerEvent("tool_ui_interacted", {
      lang,
      locale: lang,
      entry_source: entrySource,
      interaction_type: "integrity_warning_shown",
      warning_source: "workbench_integrity_banner",
      integrity_passed: model.diagnostics.integrityPassed,
      has_decoder_errors: model.diagnostics.decoderErrors.length > 0,
    });
  }, [
    claimOnce,
    entrySource,
    fileVersion,
    lang,
    model.diagnostics.decoderErrors.length,
    model.diagnostics.integrityPassed,
    passed,
  ]);

  return (
    <article
      ref={workbenchRef}
      tabIndex={-1}
      aria-label={`${copy.title}: ${model.fileName}`}
      className="overflow-hidden bg-background outline-none sm:rounded-surface sm:bg-card sm:shadow-card"
    >
      <header className="px-3 pt-3 pb-1 sm:px-6 sm:pt-5 sm:pb-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 max-w-full flex-1 basis-64 items-start gap-3">
            <div className="hidden size-10 shrink-0 place-items-center rounded-control bg-primary text-primary-foreground sm:grid">
              <FileSearch aria-hidden="true" className="size-5" />
            </div>
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="max-w-full truncate text-subheading font-semibold text-foreground sm:text-title">
                  {model.fileName}
                </h2>
                <Badge
                  variant="secondary"
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 rounded-badge px-2 py-0 text-caption font-semibold",
                    passed
                      ? "bg-success-soft text-success"
                      : "bg-warning-soft text-warning",
                  )}
                >
                  {passed ? (
                    <CheckCircle2 aria-hidden="true" className="size-3.5" />
                  ) : (
                    <CircleAlert aria-hidden="true" className="size-3.5" />
                  )}
                  {passed ? r.passed : r.failed}
                </Badge>
              </div>
              <p className="text-caption tabular-nums text-muted-foreground sm:mt-1 sm:truncate">
                {[
                  formatIdentifierLabel(model.identity.type),
                  formatBytes(model.fileSize).replace(" ", "\u00a0"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
          <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1 sm:gap-2">
            <ToolActionButton
              intent="quiet"
              onClick={onChoose}
              className="focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35"
            >
              <FolderOpen aria-hidden="true" className="size-4" />
              {copy.buttons.reset}
            </ToolActionButton>
            <DropdownMenu
              modal={false}
              onOpenChange={(open) => {
                if (open) {
                  trackFitViewerEvent("tool_ui_interacted", {
                    lang,
                    locale: lang,
                    entry_source: entrySource,
                    interaction_type: "export_menu_opened",
                    tab: normalizeTab(activeTab),
                  });
                }
              }}
            >
              <DropdownMenuTrigger asChild>
                <Button
                  ref={exportTrigger}
                  variant="secondary"
                  size="sm"
                  disabled={isExporting}
                  className="min-h-9 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 pointer-coarse:min-h-11"
                >
                  {isExporting ? (
                    <Loader2
                      className="motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Download aria-hidden="true" />
                  )}
                  {copy.viewer.exportLabel}
                  <ChevronDown aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                collisionPadding={8}
                className="min-w-40 max-w-[calc(100vw-1rem)]"
              >
                <DropdownMenuGroup>
                  {formats.map((format) => (
                    <DropdownMenuItem
                      key={format}
                      className="pointer-coarse:min-h-11"
                      onSelect={() => {
                        if (exportTrigger.current)
                          exportFile(
                            format,
                            exportTrigger.current,
                            format === "csv" ? csvGroup?.key : undefined,
                            "toolbar_menu",
                          );
                      }}
                    >
                      {format.toUpperCase()}
                      {format === "csv" &&
                        csvGroup &&
                        (lang.startsWith("zh")
                          ? `（${csvGroup.label}）`
                          : ` (${csvGroup.label})`)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      {feedback}
      {!passed && (
        <Alert className="border-0 flex flex-wrap items-center gap-2 bg-warning-soft px-4 py-3 text-body text-foreground sm:px-6">
          <CircleAlert className="size-4" aria-hidden="true" />
          {r.failedDetail}
          <Link
            prefetch={false}
            href="/fit-file-repair"
            hrefLang="en"
            className="font-medium underline underline-offset-4"
            onClick={() => {
              trackFitViewerEvent("tool_ui_interacted", {
                lang,
                locale: lang,
                entry_source: entrySource,
                interaction_type: "repair_entry_clicked",
                cta_source: "workbench_integrity_banner",
              });
            }}
          >
            {copy.viewer.repair}
          </Link>
        </Alert>
      )}

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <div className="min-w-0 sm:px-6 max-sm:[&_[role=tab]]:px-2 max-sm:[&_[role=tab]_svg]:hidden">
          <ToolTabsList
            value={activeTab}
            label={copy.title}
            options={[
              {
                value: "overview",
                label: (
                  <>
                    <ActivityIcon aria-hidden="true" className="size-4" />
                    {r.overview}
                  </>
                ),
              },
              {
                value: "map",
                label: (
                  <>
                    <MapIcon aria-hidden="true" className="size-4" />
                    {r.map}
                  </>
                ),
              },
              {
                value: "chart",
                label: (
                  <>
                    <ChartNoAxesCombined
                      aria-hidden="true"
                      className="size-4"
                    />
                    {r.chart}
                  </>
                ),
              },
              {
                value: "messages",
                label: (
                  <>
                    <Database aria-hidden="true" className="size-4" />
                    {r.messages}
                  </>
                ),
              },
            ]}
          />
        </div>

        <TabsContent
          value="overview"
          className="m-0 p-3 focus-visible:ring-inset sm:p-6"
        >
          <Overview
            model={model}
            lang={lang}
            copy={copy}
            entrySource={entrySource}
            onSelectMessageGroup={handleOpenMessageGroup}
          />
        </TabsContent>
        <TabsContent
          value="map"
          className="m-0 p-0 max-sm:[&>div]:rounded-none focus-visible:ring-inset sm:p-6"
        >
          <FitRoutePanel
            model={model}
            lang={lang}
            copy={copy}
            entrySource={entrySource}
            fileVersion={fileVersion}
            claimOnce={claimOnce}
          />
        </TabsContent>
        <TabsContent
          value="chart"
          className="m-0 py-3 focus-visible:ring-inset sm:p-6"
        >
          <FitRecordChart
            loadChart={loadChart}
            model={model}
            copy={copy}
            lang={lang}
            entrySource={entrySource}
            fileVersion={fileVersion}
            claimOnce={claimOnce}
          />
        </TabsContent>
        <TabsContent
          value="messages"
          forceMount
          className="m-0 p-0 focus-visible:ring-inset data-[state=inactive]:hidden sm:p-6"
        >
          <FitMessageBrowser
            groups={model.groups}
            lang={lang}
            copy={copy}
            loadRows={loadRows}
            exportCsv={(groupKey, invoker) =>
              exportFile("csv", invoker, groupKey, "message_group_header")
            }
            isExporting={isExporting}
            active={activeTab === "messages"}
            profileVersion={model.diagnostics.sdkProfileVersion}
            requestedGroupKey={messageGroupRequest?.key}
            requestedGroupSeq={messageGroupRequest?.seq}
            entrySource={entrySource}
          />
        </TabsContent>
      </Tabs>
    </article>
  );
}
