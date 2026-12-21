"use client";

import { ToolActionButton } from "@/components/ToolActionButton";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Database,
  Download,
  FileSearch,
  Loader2,
  Map as MapIcon,
  RotateCcw,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  ActivityIcon,
  ClimbIcon,
  DistanceIcon,
  DurationIcon,
  HeartRateIcon,
  PaceIcon,
  PowerIcon,
} from "@/components/icons/client-icons";
import { ToolTabsList } from "@/components/ToolTabsList";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { FitRoutePanel } from "./fit-route-panel";
import type { FitFileViewerPageMessages } from "../fit-view-copy";
import {
  fitDisplayUnits,
  formatSemicircleCoordinate,
  metersPerSecondToKilometersPerHour,
  metersPerSecondToPaceSecondsPerKilometer,
} from "../fit-value-format";
import type {
  FitFieldDescriptor,
  FitMessage,
  FitMessageGroup,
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
  return field.source === "unknown" ? resultsCopy.unprofiledField : field.key;
}

function fieldUnits(field: FitFieldDescriptor) {
  return fitDisplayUnits(field.units, field.type);
}

function idLabel(value: number | null) {
  return value == null ? null : `#${value}`;
}

function formatIdentifierLabel(value: string | null | undefined): string | null {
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
  if (s && sub && sub.toLowerCase() !== "generic" && sub.toLowerCase() !== s.toLowerCase()) {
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

function Metric({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="min-w-0 rounded-card bg-surface p-4 sm:p-5">
      <div className="flex items-center gap-2 text-caption text-muted-foreground">
        <span className="grid size-6 shrink-0 place-items-center rounded-compact bg-brand-soft text-brand-text">
          <Icon aria-hidden="true" className="size-3.5" />
        </span>
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-3 truncate text-display font-semibold tracking-tight tabular-nums text-foreground">
        {value}
      </div>
      {detail ? (
        <div className="mt-1 truncate text-caption text-muted-foreground">
          {detail}
        </div>
      ) : null}
    </div>
  );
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
    <div className="flex items-baseline justify-between gap-4 py-2.5 text-body">
      <dt className="shrink-0 text-caption text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          "min-w-0 truncate text-right text-caption font-medium tabular-nums text-foreground",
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
  copy,
}: {
  result: FitPageResult | null;
  lang: string;
  noRows: string;
  caption: string;
  copy: FitFileViewerPageMessages["results"];
}) {
  if (!result || result.rows.length === 0) {
    return (
      <div className="grid min-h-48 place-items-center bg-card px-6 py-10 text-center text-body text-muted-foreground">
        {noRows}
      </div>
    );
  }

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={caption}
      className="max-h-[38rem] w-full overflow-x-auto overflow-y-auto border-y border-divider focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <table className="w-max min-w-full border-collapse text-left text-caption">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 z-20 bg-surface text-foreground">
          <tr className="border-b border-divider">
            <th
              scope="col"
              className="sticky left-0 z-30 min-w-[3.25rem] bg-surface px-3.5 py-2.5 text-right font-mono font-semibold text-muted-foreground after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-divider"
            >
              #
            </th>
            {result.fields.map((field) => {
              const units = fieldUnits(field);
              const unknownId =
                field.source === "unknown" ? idLabel(field.number) : null;
              const suffix = [unknownId, units].filter(Boolean).join(" · ");
              return (
                <th
                  key={field.key}
                  scope="col"
                  className="min-w-[7.5rem] whitespace-nowrap px-4 py-2.5 font-mono font-semibold last:pr-6"
                >
                  <span className="inline-flex items-baseline gap-1.5">
                    <span className="text-foreground">
                      {fieldLabel(field, copy)}
                    </span>
                    {suffix ? (
                      <span className="text-caption font-normal text-muted-foreground">
                        {suffix}
                      </span>
                    ) : null}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-divider">
          {result.rows.map((row: FitMessage, rowIndex) => (
            <tr
              key={`${result.page}-${rowIndex}`}
              className="group align-top transition-colors odd:bg-card even:bg-surface/45 hover:bg-muted/60"
            >
              <th
                scope="row"
                className="sticky left-0 z-10 min-w-[3.25rem] bg-card px-3.5 py-2.5 text-right font-mono font-normal tabular-nums text-muted-foreground group-even:bg-surface group-hover:bg-muted after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-divider"
              >
                {(result.page - 1) * result.pageSize + rowIndex + 1}
              </th>
              {result.fields.map((field) => {
                const rawVal = row[field.key];
                const isComplex = rawVal !== null && typeof rawVal === "object";
                return (
                  <td
                    key={field.key}
                    className={cn(
                      "px-4 py-2.5 font-mono tabular-nums text-foreground last:pr-6",
                      isComplex ? "max-w-72" : "whitespace-nowrap",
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
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MessageGroupButton({
  group,
  active,
  tabbable,
  onSelect,
  onNavigate,
  lang,
  copy,
  includeUnknownData,
}: {
  group: FitMessageGroup;
  active: boolean;
  tabbable: boolean;
  onSelect: (groupKey: string) => void;
  onNavigate: (
    groupKey: string,
    direction: "next" | "previous" | "first" | "last",
  ) => void;
  lang: string;
  copy: FitFileViewerPageMessages["results"];
  includeUnknownData: boolean;
}) {
  const previewFields = group.fields.filter(
    (field) => includeUnknownData || field.source !== "unknown",
  );
  return (
    <button
      id={`fit-message-group-${group.key}`}
      type="button"
      role="option"
      onClick={() => onSelect(group.key)}
      onKeyDown={(event) => {
        const direction =
          event.key === "ArrowDown"
            ? "next"
            : event.key === "ArrowUp"
              ? "previous"
              : event.key === "Home"
                ? "first"
                : event.key === "End"
                  ? "last"
                  : null;
        if (!direction) return;
        event.preventDefault();
        onNavigate(group.key, direction);
      }}
      aria-selected={active}
      tabIndex={tabbable ? 0 : -1}
      className={cn(
        "w-full rounded-control px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-card text-foreground shadow-card"
          : "text-foreground/85 hover:bg-muted/70 hover:text-foreground",
      )}
    >
      <span className="flex items-center justify-between gap-2.5">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate font-mono text-caption font-semibold">
            {messageLabel(group, copy)}
          </span>
          {group.messageNumber != null ? (
            <span className="shrink-0 font-mono text-caption font-normal text-muted-foreground">
              {idLabel(group.messageNumber)}
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            "shrink-0 rounded-xs px-1.5 py-0.5 font-mono text-caption font-medium tabular-nums",
            active
              ? "bg-brand-soft text-brand-text"
              : "bg-muted text-muted-foreground",
          )}
        >
          {new Intl.NumberFormat(lang).format(group.count)}
        </span>
      </span>
      <span className="mt-1 block truncate font-mono text-caption font-normal text-muted-foreground">
        {previewFields
          .slice(0, 5)
          .map((field) =>
            field.source === "unknown" ? idLabel(field.number) : field.key,
          )
          .filter(Boolean)
          .join(" · ")}
      </span>
    </button>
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
  exportCsv: (groupKey: string) => Promise<void>;
  isExporting: boolean;
  active: boolean;
  profileVersion: string;
  requestedGroupKey?: string | null;
  requestedGroupSeq?: number;
}) {
  const r = copy.results;
  const standardGroups = useMemo(
    () => groups.filter((group) => group.profileDefined),
    [groups],
  );
  const [includeUnknownData, setIncludeUnknownData] = useState(
    () => standardGroups.length === 0,
  );
  const visibleGroups = includeUnknownData ? groups : standardGroups;
  const [activeGroupKey, setActiveGroupKey] = useState(
    visibleGroups[0]?.key ?? "",
  );
  const [appliedRequestSeq, setAppliedRequestSeq] = useState(0);
  const [groupQuery, setGroupQuery] = useState("");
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
        .map((field) => `${field.key} ${idLabel(field.number) ?? ""}`)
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

  if (!activeGroup) return null;

  const selectGroup = (groupKey: string) => {
    setActiveGroupKey(groupKey);
    setPage(1);
    setResult(null);
    setError(null);
    setIsLoading(true);
  };
  const toggleUnknownData = () => {
    const nextValue = !includeUnknownData;
    setIncludeUnknownData(nextValue);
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
  const moveGroupFocus = (
    groupKey: string,
    direction: "next" | "previous" | "first" | "last",
  ) => {
    if (filteredGroups.length === 0) return;
    const currentIndex = Math.max(
      0,
      filteredGroups.findIndex((group) => group.key === groupKey),
    );
    const nextIndex =
      direction === "first"
        ? 0
        : direction === "last"
          ? filteredGroups.length - 1
          : direction === "next"
            ? Math.min(filteredGroups.length - 1, currentIndex + 1)
            : Math.max(0, currentIndex - 1);
    const nextGroup = filteredGroups[nextIndex];
    if (!nextGroup) return;
    selectGroup(nextGroup.key);
    window.requestAnimationFrame(() => {
      document.getElementById(`fit-message-group-${nextGroup.key}`)?.focus();
    });
  };
  const activeGroupIsVisible = filteredGroups.some(
    (group) => group.key === activeGroup.key,
  );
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
    <div className="overflow-hidden rounded-card bg-surface">
      <div className="flex flex-col gap-3 border-b border-divider bg-surface px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <div className="text-body font-semibold text-foreground">
            {includeUnknownData ? r.rawView : r.standardView}
          </div>
          <p className="mt-0.5 text-caption text-muted-foreground">
            {(includeUnknownData
              ? r.rawViewDetail
              : r.standardViewDetail
            ).replace("{version}", profileVersion)}
          </p>
        </div>
        <button
          type="button"
          aria-pressed={includeUnknownData}
          onClick={toggleUnknownData}
          className="inline-flex h-9 shrink-0 items-center justify-center rounded-control bg-card px-3.5 text-caption font-semibold text-foreground shadow-card transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {includeUnknownData ? r.hideUnprofiled : r.showUnprofiled}
        </button>
      </div>
      <div className="grid min-h-[36rem] lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="hidden bg-surface lg:flex lg:min-h-0 lg:flex-col">
          <div className="p-3">
            <label className="relative block">
              <span className="sr-only">{r.messageType}</span>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="search"
                name="fit-message-group-search"
                autoComplete="off"
                value={groupQuery}
                onChange={(event) => setGroupQuery(event.target.value)}
                placeholder={r.messageType}
                className="h-9 w-full rounded-control border-0 bg-input-surface pl-9 pr-3 text-body text-foreground placeholder:text-muted-foreground outline-none transition focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
          </div>
          <div
            role="listbox"
            aria-label={r.messageType}
            className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 pb-3"
          >
            {filteredGroups.length > 0 ? (
              filteredGroups.map((group, index) => (
                <MessageGroupButton
                  key={group.key}
                  group={group}
                  active={group.key === activeGroup.key}
                  tabbable={
                    group.key === activeGroup.key ||
                    (!activeGroupIsVisible && index === 0)
                  }
                  onSelect={selectGroup}
                  onNavigate={moveGroupFocus}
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
          </div>
        </div>

        <section className="min-w-0 bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <div className="lg:hidden">
                <label htmlFor="fit-message-group-select" className="sr-only">
                  {r.messageType}
                </label>
                <select
                  id="fit-message-group-select"
                  value={activeGroup.key}
                  onChange={(event) => selectGroup(event.target.value)}
                  style={{ backgroundColor: "var(--surface)" }}
                  className="h-9 w-full max-w-xs rounded-control border-0 bg-surface px-3 font-mono text-body font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {visibleGroups.map((group) => (
                    <option key={group.key} value={group.key}>
                      {messageLabel(group, r)}
                      {!group.profileDefined && group.messageNumber != null
                        ? ` ${idLabel(group.messageNumber)}`
                        : ""}{" "}
                      · {new Intl.NumberFormat(lang).format(group.count)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="hidden min-w-0 items-baseline gap-2.5 lg:flex">
                <h3 className="truncate font-mono text-subheading text-foreground">
                  {messageLabel(activeGroup, r)}
                </h3>
                {!activeGroup.profileDefined &&
                activeGroup.messageNumber != null ? (
                  <span className="shrink-0 font-mono text-caption text-muted-foreground">
                    {idLabel(activeGroup.messageNumber)}
                  </span>
                ) : null}
                <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                  {r.rows.replace(
                    "{count}",
                    new Intl.NumberFormat(lang).format(activeGroup.count),
                  )}
                </span>
              </div>
            </div>
            <ToolActionButton
              intent="secondary"
              type="button"
              disabled={isExporting}
              aria-busy={isExporting}
              onClick={() => exportCsv(activeGroup.key)}
            >
              {isExporting ? (
                <Loader2
                  aria-hidden="true"
                  className="size-3.5 animate-spin motion-reduce:animate-none"
                />
              ) : (
                <Download aria-hidden="true" className="size-3.5" />
              )}
              {copy.buttons.exportCsv}
            </ToolActionButton>
          </div>

          {error ? (
            <div
              role="alert"
              className="bg-destructive-soft px-5 py-3 text-body text-destructive"
            >
              {error}
            </div>
          ) : null}

          {showLoading ? (
            <div className="space-y-2 px-4 py-5" aria-live="polite">
              <span className="sr-only">{copy.buttons.inspecting}</span>
              {Array.from({ length: 8 }, (_, index) => (
                <div
                  key={index}
                  aria-hidden="true"
                  className="h-9 animate-pulse rounded-control bg-surface motion-reduce:animate-none"
                />
              ))}
            </div>
          ) : error ? null : (
            <MessageTable
              result={currentResult}
              lang={lang}
              noRows={r.noRows}
              caption={`${messageLabel(activeGroup, r)} · ${pageLabel}`}
              copy={r}
            />
          )}

          {currentResult && !showLoading ? (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-caption text-muted-foreground sm:px-5">
              <span>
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
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => {
                    setError(null);
                    setIsLoading(true);
                    setPage((current) => Math.max(1, current - 1));
                  }}
                  aria-label={r.page
                    .replace("{page}", String(Math.max(1, page - 1)))
                    .replace("{pages}", String(pageCount))}
                  className="grid size-10 place-items-center rounded-control bg-surface text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 sm:size-9"
                >
                  <ChevronLeft aria-hidden="true" className="size-4" />
                </button>
                <span className="min-w-24 text-center font-mono text-caption tabular-nums text-muted-foreground">
                  {pageLabel}
                </span>
                <button
                  type="button"
                  disabled={page >= pageCount}
                  onClick={() => {
                    setError(null);
                    setIsLoading(true);
                    setPage((current) => Math.min(pageCount, current + 1));
                  }}
                  aria-label={r.page
                    .replace("{page}", String(Math.min(pageCount, page + 1)))
                    .replace("{pages}", String(pageCount))}
                  className="grid size-10 place-items-center rounded-control bg-surface text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 sm:size-9"
                >
                  <ChevronRight aria-hidden="true" className="size-4" />
                </button>
              </div>
            </div>
          ) : null}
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
}: {
  model: FitViewModel;
  lang: string;
  copy: FitFileViewerPageMessages;
  onSelectMessageGroup: (groupKey: string) => void;
}) {
  const r = copy.results;
  const unknown = r.unknown;
  const numFmt = useMemo(() => new Intl.NumberFormat(lang), [lang]);
  const sportDisplay = formatSportDisplay(
    model.identity.sport,
    model.identity.subSport,
    formatIdentifierLabel(model.identity.type) ?? unknown,
  );
  const activityTypeLabel = formatIdentifierLabel(model.identity.type);
  const manufacturerLabel = formatIdentifierLabel(model.identity.manufacturer);
  const productLabel = formatIdentifierLabel(model.identity.product);

  const isRunningSport =
    model.identity.sport?.toLowerCase().includes("run") ||
    model.identity.sport?.toLowerCase().includes("walk") ||
    model.identity.sport?.toLowerCase().includes("hik");

  const avgSpeedMps =
    model.summary.averageSpeedMps != null && model.summary.averageSpeedMps >= 0.45
      ? model.summary.averageSpeedMps
      : model.summary.distanceMeters != null &&
          model.summary.timerSeconds != null &&
          model.summary.timerSeconds > 0
        ? model.summary.distanceMeters / model.summary.timerSeconds
        : null;

  const maxAltitudeM = useMemo(() => {
    let maxAlt = -Infinity;
    for (const pt of model.visualization.route3d) {
      if (typeof pt.altitudeM === "number" && Number.isFinite(pt.altitudeM)) {
        if (pt.altitudeM > maxAlt) maxAlt = pt.altitudeM;
      }
    }
    return Number.isFinite(maxAlt) ? Math.round(maxAlt) : null;
  }, [model.visualization.route3d]);

  const distanceDetail =
    model.summary.totalAscentMeters != null && model.summary.totalAscentMeters >= 1
      ? `+${numFmt.format(Math.round(model.summary.totalAscentMeters))} m`
      : model.summary.laps > 0
        ? `${numFmt.format(model.summary.laps)} ${r.laps}`
        : undefined;

  // Conditional telemetry highlights — gracefully omit metrics missing from the file (no "Not in file" clutter)
  const telemetryHighlights: Array<{
    key: string;
    icon: typeof HeartRateIcon;
    iconClass: string;
    label: string;
    value: string;
    sub?: string;
  }> = [];

  if (
    model.summary.totalAscentMeters != null &&
    model.summary.totalAscentMeters >= 1
  ) {
    telemetryHighlights.push({
      key: "ascent",
      icon: ClimbIcon,
      iconClass: "text-warning",
      label: r.elevationMetric,
      value: `+${numFmt.format(Math.round(model.summary.totalAscentMeters))} m`,
      sub: maxAltitudeM != null ? `${r.maximum} ${numFmt.format(maxAltitudeM)} m` : undefined,
    });
  }

  if (avgSpeedMps != null && avgSpeedMps >= 0.45) {
    telemetryHighlights.push({
      key: "speedOrPace",
      icon: PaceIcon,
      iconClass: "text-brand-text",
      label: isRunningSport ? r.paceMetric : r.speedMetric,
      value: isRunningSport
        ? formatPaceDisplay(avgSpeedMps)
        : `${metersPerSecondToKilometersPerHour(avgSpeedMps).toFixed(1)} km/h`,
    });
  }

  if (
    model.summary.averageHeartRate != null ||
    model.summary.maxHeartRate != null
  ) {
    telemetryHighlights.push({
      key: "hr",
      icon: HeartRateIcon,
      iconClass: "text-destructive",
      label: r.heartRate,
      value:
        model.summary.averageHeartRate != null && model.summary.maxHeartRate != null
          ? `${model.summary.averageHeartRate} / ${model.summary.maxHeartRate} bpm`
          : `${model.summary.averageHeartRate ?? model.summary.maxHeartRate} bpm`,
    });
  }

  if (model.summary.averagePower != null || model.summary.maxPower != null) {
    telemetryHighlights.push({
      key: "power",
      icon: PowerIcon,
      iconClass: "text-info",
      label: r.power,
      value:
        model.summary.averagePower != null && model.summary.maxPower != null
          ? `${model.summary.averagePower} / ${model.summary.maxPower} W`
          : `${model.summary.averagePower ?? model.summary.maxPower} W`,
    });
  }

  const fileDetailRows: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: r.file, value: model.fileName, mono: true },
    { label: r.size, value: formatBytes(model.fileSize) },
    ...(activityTypeLabel ? [{ label: r.type, value: activityTypeLabel }] : []),
    ...(manufacturerLabel
      ? [{ label: r.manufacturer, value: manufacturerLabel }]
      : []),
    ...(productLabel ? [{ label: r.product, value: productLabel }] : []),
    ...(model.identity.createdAt
      ? [
          {
            label: r.created,
            value: formatDate(model.identity.createdAt, lang, unknown),
          },
        ]
      : []),
    ...(model.summary.laps > 0
      ? [{ label: r.laps, value: numFmt.format(model.summary.laps) }]
      : []),
  ];

  const displayGroups = useMemo(() => {
    const standard = model.groups.filter((g) => g.profileDefined);
    const source = standard.length > 0 ? standard : model.groups;
    return source.slice(0, 8);
  }, [model.groups]);
  const maxGroupCount = Math.max(1, ...displayGroups.map((g) => g.count));

  return (
    <div className="space-y-4">
      {/* 1. Top KPI Bento Grid (4 crisp borderless surface cards) */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          icon={ActivityIcon}
          label={r.sport}
          value={sportDisplay}
          detail={activityTypeLabel ?? undefined}
        />
        <Metric
          icon={DurationIcon}
          label={r.elapsed}
          value={formatDuration(model.summary.elapsedSeconds, unknown)}
          detail={
            model.summary.startedAt
              ? formatDate(model.summary.startedAt, lang, unknown)
              : undefined
          }
        />
        <Metric
          icon={DistanceIcon}
          label={r.distance}
          value={formatDistance(model.summary.distanceMeters, unknown)}
          detail={distanceDetail}
        />
        <Metric
          icon={Database}
          label={r.records}
          value={numFmt.format(model.summary.records)}
          detail={r.groupCount.replace("{count}", numFmt.format(model.groups.length))}
        />
      </div>

      {/* 2. Conditional Telemetry Highlights Strip (only populated metrics, zero empty clutter) */}
      {telemetryHighlights.length > 0 ? (
        <div
          className={cn(
            "grid gap-3",
            telemetryHighlights.length === 1
              ? "grid-cols-1 sm:grid-cols-2"
              : telemetryHighlights.length === 2
                ? "grid-cols-2"
                : telemetryHighlights.length === 3
                  ? "grid-cols-2 sm:grid-cols-3"
                  : "grid-cols-2 xl:grid-cols-4",
          )}
        >
          {telemetryHighlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.key}
                className="flex items-center gap-3 rounded-card bg-surface px-4 py-3.5"
              >
                <Icon
                  aria-hidden="true"
                  className={cn("size-4 shrink-0", item.iconClass)}
                />
                <div className="min-w-0">
                  <div className="truncate text-caption text-muted-foreground">
                    {item.label}
                  </div>
                  <div className="mt-0.5 truncate text-body font-semibold tabular-nums text-foreground">
                    {item.value}
                  </div>
                  {item.sub ? (
                    <div className="mt-0.5 truncate text-caption font-normal tabular-nums text-muted-foreground">
                      {item.sub}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* 3. Two Structured Bento Cards with distinct left/right surface hierarchy */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <section className="rounded-card bg-surface p-5">
          <div className="flex items-center justify-between gap-4 pb-3">
            <h3 className="text-subheading text-foreground">
              {r.overview}
            </h3>
            <span className="rounded-badge bg-muted px-2.5 py-0.5 font-mono text-caption font-medium text-foreground">
              {model.header.signature || ".FIT"}
            </span>
          </div>
          <dl className="divide-y divide-divider">
            {fileDetailRows.map((row) => (
              <DetailRow
                key={row.label}
                label={row.label}
                value={row.value}
                mono={row.mono}
              />
            ))}
          </dl>
        </section>

        <section className="rounded-card bg-muted/65 p-5 dark:bg-surface-strong/75">
          <div className="flex items-center justify-between gap-4 pb-3">
            <h3 className="text-subheading text-foreground">
              {r.messages}
            </h3>
            <span className="rounded-badge bg-card px-2.5 py-0.5 text-caption font-semibold tabular-nums text-foreground">
              {numFmt.format(model.diagnostics.totalMessages)}
            </span>
          </div>
          <div className="space-y-1.5">
            {displayGroups.map((group) => {
              const barPct = Math.max(
                5,
                Math.round(Math.sqrt(group.count / maxGroupCount) * 100),
              );
              return (
                <button
                  key={group.key}
                  type="button"
                  onClick={() => onSelectMessageGroup(group.key)}
                  className="group block w-full rounded-control px-3 py-2.5 text-left transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-caption font-semibold text-foreground">
                      {messageLabel(group, r)}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded-xs bg-card px-1.5 py-0.5 text-caption font-medium tabular-nums text-foreground">
                        {numFmt.format(group.count)}
                      </span>
                      <ChevronRight
                        aria-hidden="true"
                        className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                      />
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-track">
                    <div
                      className="h-full rounded-full bg-brand transition-all"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

function Diagnostics({
  model,
  lang,
  copy,
}: {
  model: FitViewModel;
  lang: string;
  copy: FitFileViewerPageMessages;
}) {
  const r = copy.results;
  const passed = model.diagnostics.integrityPassed;
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(17rem,0.7fr)_minmax(0,1.3fr)]">
      <section
        className={cn(
          "rounded-card p-5 sm:p-6",
          passed ? "bg-success-soft" : "bg-warning-soft",
        )}
      >
        <div className="flex items-start gap-3">
          {passed ? (
            <ShieldCheck
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-success"
            />
          ) : (
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-warning"
            />
          )}
          <div>
            <div
              className={cn(
                "text-caption font-semibold uppercase tracking-[0.1em]",
                passed ? "text-success" : "text-warning",
              )}
            >
              {r.integrity}
            </div>
            <h3 className="mt-1.5 text-display font-semibold text-foreground">
              {passed ? r.passed : r.failed}
            </h3>
            <p className="mt-2 text-body leading-6 text-foreground/85">
              {passed ? r.passedDetail : r.failedDetail}
            </p>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-card bg-surface">
        <dl className="grid sm:grid-cols-2">
          {[
            [r.signature, model.header.signature || r.unknown],
            [
              r.protocol,
              `${model.header.protocolVersion} / ${model.header.profileVersion}`,
            ],
            [
              r.definitions,
              new Intl.NumberFormat(lang).format(
                model.diagnostics.definitionCount,
              ),
            ],
            [
              r.developerFields,
              new Intl.NumberFormat(lang).format(
                model.diagnostics.developerFieldCount,
              ),
            ],
            [
              r.sdk,
              `${model.diagnostics.decodedWith} · Profile ${model.diagnostics.sdkProfileVersion}`,
            ],
          ].map(([label, value], index) => (
            <div
              key={label}
              className={cn(
                "border-divider px-5 py-4",
                index > 0 && "border-t",
                index === 1 && "sm:border-t-0 sm:border-l",
                index > 1 && index % 2 === 1 && "sm:border-l",
                index === 4 && "sm:col-span-2",
              )}
            >
              <dt className="text-caption text-muted-foreground">
                {label}
              </dt>
              <dd className="mt-1 break-words font-mono text-body font-semibold tabular-nums text-foreground">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <div className="border-t border-divider px-5 py-4">
          <div className="flex items-center gap-2 text-body font-semibold text-foreground">
            {model.diagnostics.decoderErrors.length > 0 ? (
              <CircleAlert
                aria-hidden="true"
                className="size-4 text-warning"
              />
            ) : (
              <CheckCircle2
                aria-hidden="true"
                className="size-4 text-success"
              />
            )}
            {r.decoderErrors}
          </div>
          {model.diagnostics.decoderErrors.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-body text-warning">
              {model.diagnostics.decoderErrors.map((warning, index) => (
                <li key={`${index}-${warning}`} className="break-words">
                  {warning}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-body text-muted-foreground">
              {r.noWarnings}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

export function FitResultWorkbench({
  model,
  lang,
  copy,
  isExporting,
  loadRows,
  exportFile,
  onReset,
  error,
  initialTab = "overview",
}: {
  model: FitViewModel;
  lang: string;
  copy: FitFileViewerPageMessages;
  isExporting: boolean;
  loadRows: (
    groupKey: string,
    query: string,
    page: number,
    pageSize: number,
    includeUnknownData: boolean,
  ) => Promise<FitPageResult>;
  exportFile: (format: "csv" | "json", group?: string) => Promise<void>;
  onReset: () => void;
  error: string | null;
  initialTab?: "overview" | "map" | "chart" | "messages" | "diagnostics";
}) {
  const r = copy.results;
  const passed = model.diagnostics.integrityPassed;
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [messageGroupRequest, setMessageGroupRequest] = useState<{
    key: string;
    seq: number;
  } | null>(null);
  const workbenchRef = useRef<HTMLElement>(null);

  const handleOpenMessageGroup = (groupKey: string) => {
    setMessageGroupRequest((prev) => ({
      key: groupKey,
      seq: (prev?.seq ?? 0) + 1,
    }));
    setActiveTab("messages");
  };

  useEffect(() => {
    workbenchRef.current?.focus();
  }, []);

  return (
    <article
      ref={workbenchRef}
      tabIndex={-1}
      aria-label={`${copy.title}: ${model.fileName}`}
      className="overflow-hidden rounded-surface bg-card shadow-card outline-none"
    >
      <header className="px-4 pt-5 pb-4 sm:px-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-control bg-primary text-primary-foreground">
              <FileSearch aria-hidden="true" className="size-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="max-w-full truncate text-subheading font-semibold text-foreground sm:text-title">
                  {model.fileName}
                </h2>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-badge px-2.5 py-0.5 text-caption font-semibold",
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
                </span>
              </div>
              <p className="mt-1 truncate text-caption tabular-nums text-muted-foreground">
                {[
                  formatIdentifierLabel(model.identity.type),
                  formatBytes(model.fileSize),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ToolActionButton intent="quiet" type="button" onClick={onReset}>
              <RotateCcw aria-hidden="true" className="size-3.5" />
              {copy.buttons.reset}
            </ToolActionButton>
            <ToolActionButton
              intent="primary"
              type="button"
              disabled={isExporting}
              aria-busy={isExporting}
              onClick={() => exportFile("json")}
            >
              {isExporting ? (
                <Loader2
                  aria-hidden="true"
                  className="size-3.5 animate-spin motion-reduce:animate-none"
                />
              ) : (
                <Download aria-hidden="true" className="size-3.5" />
              )}
              {copy.buttons.exportJson}
            </ToolActionButton>
          </div>
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 bg-destructive-soft px-4 py-3 text-body text-destructive sm:px-6"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </div>
      ) : null}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <div className="min-w-0 border-b border-divider px-4 sm:px-6">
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
              {
                value: "diagnostics",
                label: (
                  <>
                    <ShieldCheck aria-hidden="true" className="size-4" />
                    {r.diagnostics}
                  </>
                ),
              },
            ]}
          />
        </div>

        <TabsContent
          value="overview"
          className="m-0 p-4 focus-visible:ring-inset sm:p-6"
        >
          <Overview
            model={model}
            lang={lang}
            copy={copy}
            onSelectMessageGroup={handleOpenMessageGroup}
          />
        </TabsContent>
        <TabsContent
          value="map"
          className="m-0 p-4 focus-visible:ring-inset sm:p-6"
        >
          <FitRoutePanel model={model} lang={lang} copy={copy} />
        </TabsContent>
        <TabsContent
          value="chart"
          className="m-0 p-4 focus-visible:ring-inset sm:p-6"
        >
          <FitRecordChart model={model} copy={copy} />
        </TabsContent>
        <TabsContent
          value="messages"
          forceMount
          className="m-0 p-4 focus-visible:ring-inset data-[state=inactive]:hidden sm:p-6"
        >
          <FitMessageBrowser
            groups={model.groups}
            lang={lang}
            copy={copy}
            loadRows={loadRows}
            exportCsv={(groupKey) => exportFile("csv", groupKey)}
            isExporting={isExporting}
            active={activeTab === "messages"}
            profileVersion={model.diagnostics.sdkProfileVersion}
            requestedGroupKey={messageGroupRequest?.key}
            requestedGroupSeq={messageGroupRequest?.seq}
          />
        </TabsContent>
        <TabsContent
          value="diagnostics"
          className="m-0 p-4 focus-visible:ring-inset sm:p-6"
        >
          <Diagnostics model={model} lang={lang} copy={copy} />
        </TabsContent>
      </Tabs>
    </article>
  );
}
