"use client";

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useInitialSession } from "@/components/auth/ServerSessionProvider";
import { ChartDraftContext } from "@/hooks/home-chart-preferences";
import { cn } from "@/lib/utils";

export const HomeChartScope = createContext<string | null>(null);

export function useChartPreference(
  metric: string,
  options: readonly string[] = [metric],
  defaultCompare = true,
) {
  const viewer = useInitialSession()?.user.id;
  const scope = useContext(HomeChartScope);
  const key =
    viewer && scope
      ? JSON.stringify(["home.chart.v1", viewer, scope, metric])
      : null;
  const [saved, setSaved] = useState<{
    key: string | null;
    compare: boolean;
    metric: string;
  }>();
  const draft = useContext(ChartDraftContext);
  useEffect(() => {
    if (!key) return;
    function read() {
      try {
        const data = JSON.parse(localStorage.getItem(key!) ?? "null");
        if (typeof data?.compare === "boolean" && typeof data.metric === "string")
          setSaved({ key, compare: data.compare, metric: data.metric });
      } catch {
        /* Storage may be blocked. Keep preferences in memory. */
      }
    }
    read();
    window.addEventListener("home-chart-changed", read);
    return () => window.removeEventListener("home-chart-changed", read);
  }, [key]);
  const current = (key && draft?.changes[key]) || (saved?.key === key ? saved : undefined);
  const active = current && options.includes(current.metric)
    ? current
    : { compare: defaultCompare, metric };
  function change(patch: { compare?: boolean; metric?: string }) {
    const value = { ...active, ...patch, key };
    if (draft && key) {
      draft.set(key, { metric: value.metric, compare: value.compare });
      return;
    }
    setSaved(value);
    if (!key) return;
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ metric: value.metric, compare: value.compare }),
      );
    } catch {
      /* Session only. */
    }
  }
  return { ...active, change };
}

export function HomeChartDialog({
  title,
  open,
  onOpenChange,
  children,
  compact,
}: {
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  compact?: boolean;
}) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onOpenAutoFocus={() => {
          opener.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
        }}
        onCloseAutoFocus={(event) => {
          if (opener.current?.isConnected) {
            event.preventDefault();
            opener.current.focus({ preventScroll: true });
          }
        }}
        showFallbackTitle={false}
        aria-describedby={undefined}
        className={cn(
          "min-w-0 grid-cols-1",
          compact ? "pc:max-w-sm" : "pc:max-w-2xl",
        )}
      >
        <DialogTitle className="flex min-h-9 items-center pr-10 text-body font-semibold pc:min-h-0">
          {title}
        </DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

type Preference = ReturnType<typeof useChartPreference>;

const LONG_PRESS_MS = 500;

export function useChartSettings() {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fired = useRef(false);
  const origin = useRef({ x: 0, y: 0, at: 0 });
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  const showSettings = () => {
    cancel();
    fired.current = true;
    setOpen(true);
  };
  const moved = (e: React.PointerEvent) =>
    Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 10;
  useEffect(() => cancel, []);
  return {
    open,
    setOpen,
    events: {
      "data-chart-long-press": "",
      onPointerDown(e: React.PointerEvent) {
        cancel();
        fired.current = false;
        if (
          !e.currentTarget.contains(e.target as Node) ||
          e.button !== 0 ||
          (e.target as Element).closest(
            "button:not([data-chart-title],[data-chart-point]),input,a,[role=switch]",
          )
        )
          return;
        origin.current = { x: e.clientX, y: e.clientY, at: e.timeStamp };
        timer.current = setTimeout(showSettings, LONG_PRESS_MS);
      },
      onPointerMove(e: React.PointerEvent) {
        if (moved(e)) cancel();
      },
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onPointerUp(e: React.PointerEvent) {
        // A busy browser can deliver pointerup before the long-press timer.
        if (
          timer.current !== undefined &&
          !moved(e) &&
          e.timeStamp - origin.current.at >= LONG_PRESS_MS
        ) {
          showSettings();
        } else {
          cancel();
        }
      },
      onContextMenu(e: React.MouseEvent) {
        if (
          !e.currentTarget.contains(e.target as Node) ||
          (e.target as Element).closest("a")
        )
          return;
        e.preventDefault();
        cancel();
        setOpen(true);
      },
      onClickCapture(e: React.MouseEvent) {
        if (fired.current && e.currentTarget.contains(e.target as Node)) {
          e.stopPropagation();
          fired.current = false;
        }
      },
    },
  };
}

export function ChartSettings({
  title,
  settings,
  preference,
  options,
  trigger,
}: {
  title: string;
  trigger?: ReactNode;
  settings: { open: boolean; setOpen: (open: boolean) => void };
  preference: Preference;
  options?: { key: string; label: string }[];
}) {
  const t = useTranslations("V2HomePage.overviewChart");
  const id = useId();
  return (
    <>
      {trigger ?? (<button
        type="button"
        className="sr-only z-10 rounded-control bg-card text-sm font-medium text-foreground focus:not-sr-only focus:absolute focus:end-3 focus:top-14 focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring"
        aria-haspopup="dialog"
        aria-description={title}
        onClick={() => settings.setOpen(true)}
      >
        {t("chartSettings")}
      </button>)}
      <HomeChartDialog
        compact
        title={t("chartSettings")}
        open={settings.open}
        onOpenChange={settings.setOpen}
      >
        <div className="flex min-h-12 items-center gap-4 rounded-control bg-muted/50 px-3">
          <label htmlFor={id} className="grow text-sm font-medium">
            {t("comparePreviousPeriod")}
          </label>
          <Switch
            id={id}
            checked={preference.compare}
            onCheckedChange={(compare) => preference.change({ compare })}
          />
        </div>
        {options && options.length > 1 && (
          <div className="grid gap-1">
            {options.map(({ key, label }) => (
              <button
                type="button"
                key={key}
                aria-pressed={preference.metric === key}
                onClick={() => preference.change({ metric: key })}
                className="rounded-control px-3 py-3 text-left text-sm hover:bg-muted aria-pressed:bg-muted aria-pressed:font-semibold"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </HomeChartDialog>
    </>
  );
}

export function ChartTitle({
  title,
  onClick,
}: {
  title: string;
  onClick?: () => void;
}) {
  const typography =
    "min-w-0 text-mobile-body font-semibold text-foreground pc:text-mobile-caption pc:font-medium";
  if (!onClick) {
    return <span data-home-widget-title className={cn(typography, "truncate")}>{title}</span>;
  }
  return (
    <button
      data-chart-title
      data-home-widget-title
      type="button"
      aria-haspopup="dialog"
      onClick={onClick}
      className={cn(
        typography,
        "inline-flex min-h-8 items-center gap-1 text-start hover:text-primary focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      <span className="truncate">{title}</span>
      <HugeIcon
        icon={ArrowRight01Icon}
        className="size-3.5 shrink-0 text-muted-foreground/75"
        aria-hidden="true"
      />
    </button>
  );
}

export function CurveGrid({
  items,
  slots,
  unit,
  compare = true,
  dimension = "duration",
  caption,
  selected,
  select,
}: {
  slots?: readonly { key: string; label: string }[];
  items: {
    key: string;
    label: string;
    current: string;
    best?: string | null;
  }[];
  unit: string;
  compare?: boolean;
  dimension?: "distance" | "duration";
  caption?: string;
  selected?: string | null;
  select: (key: string | null) => void;
}) {
  const t = useTranslations("V2HomePage.overviewChart");
  const tAnalytics = useTranslations("V2HomePage.deepAnalytics");
  const dimensionLabel = tAnalytics(dimension);
  const periodHeader = unit ? `${t("chartPeriod")} (${unit})` : t("chartPeriod");
  // Keep missing durations in their own slot so neither a new period nor
  // a partial response reflows the comparison grid or moves the controls.
  const cells = slots?.map(slot => items.find(item => item.key === slot.key) ?? {
    ...slot, current: "—", best: null,
  }) ?? items;
  return (
    <>
      <div
        data-testid="curve-table"
        className="hidden overflow-x-auto rounded-control bg-surface/50 dark:bg-card/70 md:block"
      >
        <table className="w-full border-collapse text-body tabular-nums">
          <caption className="sr-only">{caption ?? dimensionLabel}</caption>
          <thead className="border-b border-divider bg-surface/80 dark:bg-surface/60">
            <tr>
              <th
                scope="col"
                className="whitespace-nowrap px-4 py-2 text-left text-caption font-medium text-muted-foreground"
              >
                {dimensionLabel}
              </th>
              <th
                scope="col"
                className="whitespace-nowrap px-4 py-2 text-right text-caption font-medium text-muted-foreground"
              >
                {periodHeader}
              </th>
              {compare && (
                <th
                  scope="col"
                  className="whitespace-nowrap px-4 py-2 text-right text-caption font-medium text-muted-foreground"
                >
                  {t("all")}
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-divider">
            {cells.map((item) => {
              const isEmpty = item.current === "—";
              const isSelected = !isEmpty && item.key === selected;
              const toggle = () =>
                select(selected === item.key ? null : item.key);
              return (
                <tr
                  key={item.key}
                  data-state={isSelected ? "selected" : undefined}
                  onClick={isEmpty ? undefined : toggle}
                  className={cn(
                    "transition-colors",
                    !isEmpty && "cursor-pointer hover:bg-muted/70",
                    "data-[state=selected]:bg-surface-pressed/70 data-[state=selected]:hover:bg-surface-pressed/80",
                  )}
                >
                  <th
                    scope="row"
                    className={cn(
                      "whitespace-nowrap px-4 py-2 text-left font-medium",
                      isSelected && "shadow-[inset_3px_0_0_var(--primary)]",
                    )}
                  >
                    <button
                      type="button"
                      disabled={isEmpty}
                      aria-pressed={isSelected}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggle();
                      }}
                      className={cn(
                        "inline-flex items-center rounded-xs text-left font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                        isEmpty
                          ? "cursor-default text-muted-foreground"
                          : "text-foreground",
                      )}
                    >
                      {item.label}
                    </button>
                  </th>
                  <td
                    className={cn(
                      "whitespace-nowrap px-4 py-2 text-right tabular-nums",
                      isEmpty
                        ? "font-normal text-muted-foreground/50"
                        : "font-semibold text-foreground",
                    )}
                  >
                    {item.current}
                  </td>
                  {compare && (
                    <td
                      className={cn(
                        "whitespace-nowrap px-4 py-2 text-right tabular-nums",
                        item.best
                          ? "font-medium text-muted-foreground"
                          : "text-muted-foreground/50",
                      )}
                    >
                      {item.best ?? "—"}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div
        data-testid="curve-card-grid"
        className={cn(
          "grid gap-3 tabular-nums sm:gap-4 md:hidden",
          cells.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3",
        )}
      >
        {cells.map((item) => (
          <button
            key={item.key}
            type="button"
            disabled={item.current === "—"}
            aria-pressed={item.key === selected}
            onClick={() => select(selected === item.key ? null : item.key)}
            className="flex min-w-0 flex-col gap-2 rounded-control bg-muted/50 px-3 py-3 text-mobile-caption leading-5 dark:bg-card/70 hover:bg-muted aria-pressed:ring-2 aria-pressed:ring-primary sm:p-4 sm:text-sm"
          >
            <span className="flex flex-wrap items-baseline justify-between gap-x-1">
              <strong className="text-base">{item.label}</strong>
              <span
                className={cn(
                  "text-muted-foreground",
                  unit.length > 4 && "sr-only sm:not-sr-only",
                )}
              >
                {unit}
              </span>
            </span>
            <span className="flex flex-wrap items-baseline justify-between gap-x-1">
              {t("chartPeriod")}
              <strong className="text-lg font-semibold leading-tight sm:text-xl">
                {item.current}
              </strong>
            </span>
            {compare && (
              <span className="flex flex-wrap items-baseline justify-between gap-x-1 text-muted-foreground">
                {t("all")}
                <span>{item.best ?? "—"}</span>
              </span>
            )}
          </button>
        ))}
      </div>
    </>
  );
}
