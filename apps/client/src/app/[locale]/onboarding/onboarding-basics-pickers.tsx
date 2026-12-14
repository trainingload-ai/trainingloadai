"use client";

import { Calendar03Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { useMobileOnlyOpen } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import {
  measurementAtOffset,
  measurementOffset,
  measurementRuler,
  type MeasurementKind,
  type PickerUnitSystem,
} from "./onboarding-picker-model";

function PickerSheet({
  label,
  description,
  displayValue,
  unit,
  open,
  onOpenChange,
  onConfirm,
  onClear,
  children,
}: {
  label: string;
  description: string;
  displayValue: string;
  unit?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onClear?: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("OnboardingPage.picker");
  const sharedT = useTranslations("SharedUI");
  const mobileOpen = useMobileOnlyOpen(open, onOpenChange);

  return (
    <Drawer
      open={mobileOpen}
      onOpenChange={onOpenChange}
      shouldScaleBackground={false}
    >
      <DrawerTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="touch"
          className="w-full justify-between"
          aria-label={`${label} ${displayValue}${unit ? ` ${unit}` : ""}`}
        >
          <span>{displayValue}</span>
          {unit ? (
            <span className="text-muted-foreground">{unit}</span>
          ) : (
            <HugeIcon icon={Calendar03Icon} data-icon="inline-end" />
          )}
        </Button>
      </DrawerTrigger>
      <DrawerContent className="max-h-[85dvh]">
        <DrawerHeader className="text-left">
          <div className="flex items-center justify-between gap-3">
            <DrawerTitle>{label}</DrawerTitle>
            <DrawerClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-touch"
                aria-label={sharedT("close")}
                onPointerDown={(event) => event.stopPropagation()}
                onPointerUp={(event) => event.stopPropagation()}
              >
                <HugeIcon icon={Cancel01Icon} />
              </Button>
            </DrawerClose>
          </div>
          <DrawerDescription>{description}</DrawerDescription>
        </DrawerHeader>
        <div
          className="min-h-0 overflow-y-auto overscroll-contain px-4"
          data-vaul-no-drag
          onPointerDown={(event) => event.stopPropagation()}
          onPointerUp={(event) => event.stopPropagation()}
        >
          {children}
        </div>
        <DrawerFooter
          className="flex-row"
          onPointerDown={(event) => event.stopPropagation()}
          onPointerUp={(event) => event.stopPropagation()}
        >
          {onClear ? (
            <Button
              type="button"
              variant="outline"
              size="touch-sm"
              className="flex-1"
              onClick={onClear}
            >
              {t("clear")}
            </Button>
          ) : null}
          <Button
            type="button"
            size="touch-sm"
            className="flex-[2]"
            onClick={onConfirm}
          >
            {t("confirm")}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

const FALLBACK_WHEEL_ROW_HEIGHT = 44;

function measureWheelRowHeight(
  container: HTMLDivElement | null,
  optionElements: Array<HTMLDivElement | null>,
): number {
  const firstOption = optionElements.find(Boolean);
  if (firstOption) {
    const rectHeight = firstOption.getBoundingClientRect().height;
    if (rectHeight > 0) return rectHeight;
    if (firstOption.offsetHeight > 0) return firstOption.offsetHeight;
    if (typeof window !== "undefined") {
      const computedHeight = Number.parseFloat(
        window.getComputedStyle(firstOption).height,
      );
      if (Number.isFinite(computedHeight) && computedHeight > 0) {
        return computedHeight;
      }
    }
  }
  if (container && typeof window !== "undefined") {
    const rootFontSize = Number.parseFloat(
      window.getComputedStyle(document.documentElement).fontSize,
    );
    if (Number.isFinite(rootFontSize) && rootFontSize > 0) {
      return rootFontSize * 2.75;
    }
  }
  return FALLBACK_WHEEL_ROW_HEIGHT;
}

function getWheelCenteredScrollTop(
  container: HTMLDivElement,
  optionElements: Array<HTMLDivElement | null>,
  optionIndex: number,
): number {
  const option = optionElements[optionIndex];
  if (option && container.clientHeight > 0 && option.offsetHeight > 0) {
    return Math.max(
      0,
      option.offsetTop + option.offsetHeight / 2 - container.clientHeight / 2,
    );
  }
  return optionIndex * measureWheelRowHeight(container, optionElements);
}

function resolveClosestWheelIndex(
  container: HTMLDivElement,
  optionElements: Array<HTMLDivElement | null>,
  optionCount: number,
): number {
  if (optionCount <= 0) return 0;
  const containerRect = container.getBoundingClientRect();
  const firstOption = optionElements[0];
  const firstRect = firstOption?.getBoundingClientRect();

  // Primary geometric path: compare each option's visual center to the
  // container's visual center (exact across any root font size / CSS scale).
  if (containerRect.height > 0 && firstRect && firstRect.height > 0) {
    const containerCenter = containerRect.top + containerRect.height / 2;
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < optionCount; i += 1) {
      const el = optionElements[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) continue;
      const optionCenter = rect.top + rect.height / 2;
      const distance = Math.abs(optionCenter - containerCenter);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    if (Number.isFinite(bestDistance)) return bestIndex;
  }

  // Secondary layout-offset path (works when offsetTop/offsetHeight are populated).
  if (
    container.clientHeight > 0 &&
    firstOption &&
    firstOption.offsetHeight > 0
  ) {
    const containerCenter = container.scrollTop + container.clientHeight / 2;
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < optionCount; i += 1) {
      const el = optionElements[i];
      if (!el || el.offsetHeight <= 0) continue;
      const optionCenter = el.offsetTop + el.offsetHeight / 2;
      const distance = Math.abs(optionCenter - containerCenter);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    if (Number.isFinite(bestDistance)) return bestIndex;
  }

  // Fallback for zero-layout test environments (jsdom).
  const rowHeight = measureWheelRowHeight(container, optionElements);
  return Math.max(
    0,
    Math.min(optionCount - 1, Math.round(container.scrollTop / rowHeight)),
  );
}

function ScrollWheel({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: number; label: string }>;
  value: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const scroll = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const suppressScrollRef = useRef(false);
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const currentIndexRef = useRef(index);
  currentIndexRef.current = index;

  useLayoutEffect(() => {
    const container = scroll.current;
    if (!container) return;
    const alignToSelected = () => {
      const targetTop = getWheelCenteredScrollTop(
        container,
        optionRefs.current,
        currentIndexRef.current,
      );
      if (Math.abs(container.scrollTop - targetTop) < 0.5) return;
      suppressScrollRef.current = true;
      container.scrollTop = targetTop;
      suppressScrollRef.current = false;
    };
    alignToSelected();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(alignToSelected);
    observer.observe(container);
    const firstOption = optionRefs.current[0];
    if (firstOption) observer.observe(firstOption);
    return () => observer.disconnect();
  }, [options.length]);

  const choose = (nextIndex: number) => {
    const bounded = Math.max(0, Math.min(options.length - 1, nextIndex));
    currentIndexRef.current = bounded;
    onChange(options[bounded].value);
    const container = scroll.current;
    if (container) {
      const targetTop = getWheelCenteredScrollTop(
        container,
        optionRefs.current,
        bounded,
      );
      suppressScrollRef.current = true;
      if (typeof container.scrollTo === "function") {
        container.scrollTo({ top: targetTop });
      } else {
        container.scrollTop = targetTop;
      }
      suppressScrollRef.current = false;
    }
  };

  return (
    <div className="min-w-0 flex-1">
      <p className="mb-2 text-center text-sm text-muted-foreground">{label}</p>
      <div className="relative">
        <div className="pointer-events-none absolute inset-x-0 top-[5.5rem] h-11 rounded-control bg-muted" />
        <div
          ref={scroll}
          role="listbox"
          aria-label={label}
          aria-activedescendant={`${id}-${index}`}
          tabIndex={0}
          data-vaul-no-drag
          className="relative h-[13.75rem] snap-y snap-mandatory overflow-y-auto overscroll-contain py-[5.5rem] outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-scrollbar]:hidden"
          onScroll={(event) => {
            if (suppressScrollRef.current) return;
            const next = resolveClosestWheelIndex(
              event.currentTarget,
              optionRefs.current,
              options.length,
            );
            currentIndexRef.current = next;
            onChange(options[next].value);
          }}
          onKeyDown={(event) => {
            const next =
              event.key === "ArrowDown"
                ? index + 1
                : event.key === "ArrowUp"
                  ? index - 1
                  : event.key === "PageDown"
                    ? index + 5
                    : event.key === "PageUp"
                      ? index - 5
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? options.length - 1
                          : null;
            if (next == null) return;
            event.preventDefault();
            choose(next);
          }}
        >
          {options.map((option, optionIndex) => (
            <div
              key={option.value}
              ref={(element) => {
                optionRefs.current[optionIndex] = element;
              }}
              id={`${id}-${optionIndex}`}
              role="option"
              aria-selected={option.value === value}
              className={cn(
                "flex h-11 shrink-0 snap-center items-center justify-center text-lg tabular-nums",
                option.value === value
                  ? "font-semibold text-foreground"
                  : "text-muted-foreground",
              )}
              onClick={() => choose(optionIndex)}
            >
              {option.label}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function OnboardingBirthMonthPicker({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const locale = useLocale();
  const t = useTranslations("OnboardingPage.picker");
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(1995);
  const [month, setMonth] = useState(9);
  const currentYear = new Date().getFullYear();
  const years = useMemo(
    () =>
      Array.from({ length: 93 }, (_, index) => {
        const year = currentYear - 100 + index;
        return { value: year, label: String(year) };
      }),
    [currentYear],
  );
  const months = useMemo(
    () =>
      Array.from({ length: 12 }, (_, index) => ({
        value: index + 1,
        label: new Intl.DateTimeFormat(locale, { month: "short" }).format(
          new Date(2000, index, 1),
        ),
      })),
    [locale],
  );

  return (
    <PickerSheet
      label={label}
      description={description}
      displayValue={value || t("notSet")}
      open={open}
      onOpenChange={(next) => {
        if (next) {
          const parsedYear = Number(value.slice(0, 4)) || 1995;
          setYear(
            Math.max(currentYear - 100, Math.min(currentYear - 8, parsedYear)),
          );
          setMonth(Math.max(1, Math.min(12, Number(value.slice(5, 7)) || 9)));
        }
        setOpen(next);
      }}
      onConfirm={() => {
        onChange(`${year}-${String(month).padStart(2, "0")}`);
        setOpen(false);
      }}
    >
      {open ? (
        <div className="flex gap-3 pb-2">
          <ScrollWheel
            label={t("year")}
            options={years}
            value={year}
            onChange={setYear}
          />
          <ScrollWheel
            label={t("month")}
            options={months}
            value={month}
            onChange={setMonth}
          />
        </div>
      ) : null}
    </PickerSheet>
  );
}

function MeasurementRuler({
  kind,
  unitSystem,
  label,
  unit,
  value,
  onChange,
}: {
  kind: MeasurementKind;
  unitSystem: PickerUnitSystem;
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const locale = useLocale();
  const [ruler] = useState(() => measurementRuler(kind, value, unitSystem));
  const [extent, setExtent] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const interacting = useRef(false);
  const current = useRef(Number(value));
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const vertical = kind === "height";
  const distance = measurementOffset(ruler.max, ruler);
  const marks = useMemo(
    () =>
      Array.from(
        {
          length:
            Math.floor(ruler.max / ruler.majorEvery) -
            Math.ceil(ruler.min / ruler.majorEvery) +
            1,
        },
        (_, index) =>
          (Math.ceil(ruler.min / ruler.majorEvery) + index) * ruler.majorEvery,
      ),
    [ruler],
  );
  current.current = Number(value);

  useLayoutEffect(() => {
    const element = scroll.current;
    if (!element) return;
    const measure = () => {
      setExtent(vertical ? element.clientHeight : element.clientWidth);
      const offset = measurementOffset(current.current, ruler);
      element.scrollTo(vertical ? { top: offset } : { left: offset });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ruler, vertical]);
  useEffect(() => () => clearTimeout(settleTimer.current), []);

  const choose = (next: number) => {
    clearTimeout(settleTimer.current);
    interacting.current = false;
    const bounded = measurementAtOffset(measurementOffset(next, ruler), ruler);
    onChange(String(bounded));
    const offset = measurementOffset(bounded, ruler);
    scroll.current?.scrollTo(vertical ? { top: offset } : { left: offset });
  };

  return (
    <div className="flex flex-col gap-4 pb-2">
      <p className="text-center tabular-nums">
        <span className="text-5xl font-semibold tracking-tight">
          {Number(value).toLocaleString(locale, {
            minimumFractionDigits: kind === "weight" ? 1 : 0,
            maximumFractionDigits: 2,
          })}
        </span>
        <span className="ml-2 text-lg text-muted-foreground">{unit}</span>
      </p>
      <div className="relative">
        <div
          ref={scroll}
          role="spinbutton"
          aria-label={label}
          aria-valuemin={ruler.min}
          aria-valuemax={ruler.max}
          aria-valuenow={Number(value)}
          aria-valuetext={`${value} ${unit}`}
          tabIndex={0}
          data-vaul-no-drag
          className={cn(
            "relative overscroll-contain rounded-control outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-scrollbar]:hidden",
            vertical
              ? "h-[220px] overflow-y-auto touch-pan-y"
              : "h-28 overflow-x-auto touch-pan-x",
          )}
          onPointerDown={() => {
            interacting.current = true;
          }}
          onWheel={() => {
            interacting.current = true;
          }}
          onScroll={(event) => {
            if (!interacting.current) return;
            const offset = vertical
              ? event.currentTarget.scrollTop
              : event.currentTarget.scrollLeft;
            const next = measurementAtOffset(offset, ruler);
            current.current = next;
            onChange(String(next));
            clearTimeout(settleTimer.current);
            settleTimer.current = setTimeout(
              () => choose(current.current),
              180,
            );
          }}
          onKeyDown={(event) => {
            const delta =
              event.key === "ArrowUp" || event.key === "ArrowRight"
                ? ruler.step
                : event.key === "ArrowDown" || event.key === "ArrowLeft"
                  ? -ruler.step
                  : event.key === "PageUp"
                    ? ruler.majorEvery
                    : event.key === "PageDown"
                      ? -ruler.majorEvery
                      : null;
            const next =
              event.key === "Home"
                ? ruler.min
                : event.key === "End"
                  ? ruler.max
                  : delta == null
                    ? null
                    : Number(value) + delta;
            if (next == null) return;
            event.preventDefault();
            choose(next);
          }}
        >
          <div
            aria-hidden="true"
            className="relative"
            style={
              vertical
                ? { height: distance + extent }
                : { width: distance + extent, height: "100%" }
            }
          >
            <div
              className="absolute"
              style={{
                ...(vertical
                  ? {
                      top: extent / 2,
                      left: 24,
                      height: distance + 1,
                      width: 96,
                    }
                  : {
                      left: extent / 2,
                      bottom: 0,
                      width: distance + 1,
                      height: 80,
                    }),
                backgroundImage: `repeating-linear-gradient(to ${vertical ? "bottom" : "right"}, var(--track) 0, var(--track) 1px, transparent 1px, transparent ${ruler.spacing}px)`,
                backgroundSize: vertical ? "20px 100%" : "100% 20px",
                backgroundRepeat: "no-repeat",
                backgroundPosition: vertical ? "left top" : "left bottom",
              }}
            >
              {marks.map((mark) => (
                <div
                  key={mark}
                  className={cn(
                    "absolute flex text-sm tabular-nums text-muted-foreground",
                    vertical
                      ? "-translate-y-1/2 items-center gap-3"
                      : "-translate-x-1/2 flex-col items-center gap-2",
                  )}
                  style={
                    vertical
                      ? { top: measurementOffset(mark, ruler) }
                      : { left: measurementOffset(mark, ruler), bottom: 0 }
                  }
                >
                  {vertical ? (
                    <span className="h-px w-8 bg-muted-foreground" />
                  ) : null}
                  <span>{mark}</span>
                  {!vertical ? (
                    <span className="h-8 w-px bg-muted-foreground" />
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute bg-brand",
            vertical
              ? "inset-x-6 top-1/2 h-0.5"
              : "bottom-0 left-1/2 h-16 w-0.5",
          )}
        />
      </div>
    </div>
  );
}

export function OnboardingMeasurementPicker({
  kind,
  label,
  description,
  unitSystem,
  value,
  onChange,
}: {
  kind: MeasurementKind;
  label: string;
  description: string;
  unitSystem: PickerUnitSystem;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useTranslations("OnboardingPage.picker");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const unit =
    kind === "weight"
      ? unitSystem === "metric"
        ? "kg"
        : "lb"
      : unitSystem === "metric"
        ? "cm"
        : "in";

  return (
    <PickerSheet
      label={label}
      description={description}
      displayValue={value || t("notSet")}
      unit={unit}
      open={open}
      onOpenChange={(next) => {
        if (next)
          setDraft(String(measurementRuler(kind, value, unitSystem).initial));
        setOpen(next);
      }}
      onConfirm={() => {
        onChange(draft);
        setOpen(false);
      }}
      onClear={() => {
        onChange("");
        setOpen(false);
      }}
    >
      {open ? (
        <MeasurementRuler
          kind={kind}
          unitSystem={unitSystem}
          label={label}
          unit={unit}
          value={draft}
          onChange={setDraft}
        />
      ) : null}
    </PickerSheet>
  );
}

export function OnboardingNumberPicker({
  label,
  description,
  unit,
  value,
  min,
  max,
  initial,
  onChange,
}: {
  label: string;
  description: string;
  unit: string;
  value: string;
  min: number;
  max: number;
  initial: number;
  onChange: (value: string) => void;
}) {
  const t = useTranslations("OnboardingPage.picker");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(initial);
  const options = useMemo(
    () =>
      Array.from({ length: max - min + 1 }, (_, index) => ({
        value: min + index,
        label: `${min + index} ${unit}`,
      })),
    [min, max, unit],
  );

  return (
    <PickerSheet
      label={label}
      description={description}
      displayValue={value || t("notSet")}
      unit={unit}
      open={open}
      onOpenChange={(next) => {
        if (next)
          setDraft(
            value.trim() && Number.isFinite(Number(value))
              ? Math.max(min, Math.min(max, Math.round(Number(value))))
              : initial,
          );
        setOpen(next);
      }}
      onConfirm={() => {
        onChange(String(draft));
        setOpen(false);
      }}
      onClear={() => {
        onChange("");
        setOpen(false);
      }}
    >
      {open ? (
        <ScrollWheel
          label={label}
          options={options}
          value={draft}
          onChange={setDraft}
        />
      ) : null}
    </PickerSheet>
  );
}
