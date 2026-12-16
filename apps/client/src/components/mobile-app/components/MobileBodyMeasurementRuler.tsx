"use client";

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

export type BodyMeasurementKind = "height" | "weight";

type RulerSpec = {
  min: number;
  max: number;
  step: number;
  spacing: number;
  majorEvery: number;
  initial: number;
};

function buildRulerSpec(kind: BodyMeasurementKind, min: number, max: number, current: number | null): RulerSpec {
  const step = kind === "weight" ? 0.1 : 1;
  const fallback = kind === "weight" ? 70 : 175;
  const initial =
    current != null && Number.isFinite(current) && current >= min && current <= max
      ? current
      : fallback;
  return {
    min,
    max,
    step,
    spacing: kind === "weight" ? 10 : 8,
    majorEvery: kind === "height" ? 10 : 1,
    initial,
  };
}

function formatMeasurementReadout(raw: string, fallback: number, kind: BodyMeasurementKind): string {
  const numeric = Number(raw.trim());
  const value = raw.trim() && Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
  if (kind === "weight") {
    return Number.isInteger(value * 10) ? value.toFixed(1) : String(value);
  }
  return String(value);
}

function measurementOffset(value: number, ruler: RulerSpec): number {
  const clamped = Math.max(ruler.min, Math.min(ruler.max, value));
  return ((clamped - ruler.min) / ruler.step) * ruler.spacing;
}

function measurementAtOffset(offset: number, ruler: RulerSpec): number {
  const index = Math.round(Math.max(0, offset) / ruler.spacing);
  const value = Math.min(ruler.max, ruler.min + index * ruler.step);
  return Number(value.toFixed(1));
}

const RulerChunk = memo(function RulerChunk({
  ruler,
  page,
  vertical,
  crossExtent,
  offsetPx,
}: {
  ruler: RulerSpec;
  page: number;
  vertical: boolean;
  crossExtent: number;
  offsetPx: number;
}) {
  const { majorPath, minorPath, labels, length } = useMemo(() => {
    let major = "";
    let minor = "";
    const tickLabels: { position: number; text: string }[] = [];
    const totalTicks = Math.round((ruler.max - ruler.min) / ruler.step) + 1;
    const count = Math.min(10, totalTicks - page * 10);
    for (let i = 0; i < count; i++) {
      const value = Number((ruler.min + (page * 10 + i) * ruler.step).toFixed(1));
      const position = 24 + i * ruler.spacing;
      const big = Math.abs(value / ruler.majorEvery - Math.round(value / ruler.majorEvery)) < 1e-6;
      const halfMajor = ruler.majorEvery / 2;
      const middle =
        !big && Math.abs(value / halfMajor - Math.round(value / halfMajor)) < 1e-6;
      const size = big ? 32 : middle ? 22 : 14;
      const mark = vertical
        ? `M0 ${position}h${size}`
        : `M${position} ${crossExtent - 6}v-${size}`;
      if (big) {
        major += mark;
        tickLabels.push({ position, text: String(Math.round(value)) });
      } else {
        minor += mark;
      }
    }
    return {
      majorPath: major,
      minorPath: minor,
      labels: tickLabels,
      length: count * ruler.spacing,
    };
  }, [crossExtent, page, ruler, vertical]);

  return (
    <div
      className="pointer-events-none absolute text-muted-foreground"
      style={
        vertical
          ? { top: offsetPx, left: 0, width: crossExtent, height: length }
          : { left: offsetPx, bottom: 0, width: length, height: crossExtent }
      }
    >
      <svg
        width={vertical ? crossExtent : length + 48}
        height={vertical ? length + 48 : crossExtent}
        aria-hidden="true"
        style={
          vertical
            ? { position: "absolute", top: -24, left: 0, overflow: "visible" }
            : { position: "absolute", left: -24, bottom: 0, overflow: "visible" }
        }
      >
        {minorPath ? (
          <path d={minorPath} stroke="currentColor" strokeOpacity={0.35} strokeWidth={1} fill="none" />
        ) : null}
        {majorPath ? (
          <path d={majorPath} stroke="currentColor" strokeOpacity={0.65} strokeWidth={1.5} fill="none" />
        ) : null}
        {labels.map((item) => (
          <text
            key={item.text}
            x={vertical ? 44 : item.position}
            y={vertical ? item.position + 5 : crossExtent - 52}
            fill="currentColor"
            fillOpacity={0.7}
            fontSize={14}
            textAnchor={vertical ? "start" : "middle"}
          >
            {item.text}
          </text>
        ))}
      </svg>
    </div>
  );
});

/** Mirrors apps/mobile BodyMeasurementEditor: vertical ruler for height, horizontal ruler for weight. */
export function MobileBodyMeasurementRuler({
  kind,
  label,
  unit,
  min,
  max,
  value,
  currentValue,
  currentLabel,
  todayFooter,
  onChange,
}: {
  kind: BodyMeasurementKind;
  label: string;
  unit: string;
  min: number;
  max: number;
  value: string;
  currentValue?: number;
  currentLabel: string;
  todayFooter: string;
  onChange: (value: string) => void;
}) {
  const vertical = kind === "height";
  const parsedDraft = value.trim() ? Number(value) : Number.NaN;
  const numericValue = Number.isFinite(parsedDraft) ? parsedDraft : null;
  const ruler = useMemo(
    () => buildRulerSpec(kind, min, max, currentValue ?? numericValue),
    [currentValue, kind, max, min, numericValue],
  );
  const activeNumber = numericValue ?? ruler.initial;
  const totalTicks = Math.round((ruler.max - ruler.min) / ruler.step) + 1;
  const totalPages = Math.ceil(totalTicks / 10);
  const pageLength = 10 * ruler.spacing;
  const trackLength = (totalTicks - 1) * ruler.spacing;

  const scrollerRef = useRef<HTMLDivElement>(null);
  const [viewportExtent, setViewportExtent] = useState(vertical ? 304 : 358);
  const [scrollOffset, setScrollOffset] = useState(() => measurementOffset(activeNumber, ruler));
  const lastReportedRef = useRef<number | null>(numericValue);
  const isUserScrollingRef = useRef(false);
  const scrollIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragRef = useRef<{ pointerId: number; startCoord: number; startScroll: number } | null>(null);

  const paddingExtent = viewportExtent / 2;

  useLayoutEffect(() => {
    const node = scrollerRef.current;
    if (!node) return;
    const measure = () => {
      const nextExtent = vertical ? node.clientHeight : node.clientWidth;
      if (nextExtent > 0) setViewportExtent(nextExtent);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [vertical]);

  // Sync scroll position when opening or when value changes externally (e.g. keyboard or reset).
  useLayoutEffect(() => {
    const node = scrollerRef.current;
    if (!node || isUserScrollingRef.current) return;
    const target = measurementOffset(activeNumber, ruler);
    if (vertical) {
      if (Math.abs(node.scrollTop - target) > 0.5) node.scrollTop = target;
    } else {
      if (Math.abs(node.scrollLeft - target) > 0.5) node.scrollLeft = target;
    }
    setScrollOffset(target);
    lastReportedRef.current = numericValue;
  }, [activeNumber, numericValue, ruler, vertical, viewportExtent]);

  useEffect(
    () => () => {
      if (scrollIdleTimerRef.current) clearTimeout(scrollIdleTimerRef.current);
    },
    [],
  );

  const commitValue = useCallback(
    (next: number) => {
      const clamped = Math.max(ruler.min, Math.min(ruler.max, next));
      const normalized = Number(clamped.toFixed(1));
      lastReportedRef.current = normalized;
      onChange(String(normalized));
    },
    [onChange, ruler.max, ruler.min],
  );

  const handleScroll = () => {
    const node = scrollerRef.current;
    if (!node) return;
    const pos = vertical ? node.scrollTop : node.scrollLeft;
    setScrollOffset(pos);
    isUserScrollingRef.current = true;
    if (scrollIdleTimerRef.current) clearTimeout(scrollIdleTimerRef.current);
    scrollIdleTimerRef.current = setTimeout(() => {
      isUserScrollingRef.current = false;
    }, 120);
    const next = measurementAtOffset(pos, ruler);
    if (next !== lastReportedRef.current) {
      commitValue(next);
    }
  };

  // Allow direct mouse dragging in desktop preview browsers in addition to native touch scrolling.
  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const node = scrollerRef.current;
    if (!node) return;
    node.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startCoord: vertical ? event.clientY : event.clientX,
      startScroll: vertical ? node.scrollTop : node.scrollLeft,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const node = scrollerRef.current;
    if (!drag || !node || drag.pointerId !== event.pointerId) return;
    const delta = (vertical ? event.clientY : event.clientX) - drag.startCoord;
    const nextScroll = Math.max(0, Math.min(trackLength, drag.startScroll - delta));
    if (vertical) node.scrollTop = nextScroll;
    else node.scrollLeft = nextScroll;
  };

  const endMouseDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const deltaStep = event.shiftKey ? ruler.majorEvery : ruler.step;
    let next: number | null = null;
    if (event.key === "ArrowUp" || event.key === "ArrowRight") next = activeNumber + deltaStep;
    else if (event.key === "ArrowDown" || event.key === "ArrowLeft") next = activeNumber - deltaStep;
    else if (event.key === "PageUp") next = activeNumber + ruler.majorEvery;
    else if (event.key === "PageDown") next = activeNumber - ruler.majorEvery;
    else if (event.key === "Home") next = ruler.min;
    else if (event.key === "End") next = ruler.max;
    if (next === null) return;
    event.preventDefault();
    isUserScrollingRef.current = false;
    commitValue(next);
  };

  const visiblePages = useMemo(() => {
    const startPx = Math.max(0, scrollOffset - viewportExtent);
    const endPx = scrollOffset + viewportExtent * 1.5;
    const firstPage = Math.max(0, Math.floor(startPx / pageLength) - 1);
    const lastPage = Math.min(totalPages - 1, Math.ceil(endPx / pageLength) + 1);
    const list: number[] = [];
    for (let page = firstPage; page <= lastPage; page++) list.push(page);
    return list;
  }, [pageLength, scrollOffset, totalPages, viewportExtent]);

  const formattedHero = formatMeasurementReadout(value, ruler.initial, kind);
  const formattedCurrent =
    currentValue != null
      ? `${kind === "weight" && Number.isInteger(currentValue * 10) ? currentValue.toFixed(1) : currentValue} ${unit}`
      : "—";

  const readout = (
    <div className="flex min-w-0 flex-col items-center gap-2">
      <div className="flex items-baseline justify-center gap-2">
        <span
          className="font-semibold tabular-nums text-foreground"
          style={{ fontSize: vertical ? 56 : 52, lineHeight: vertical ? "64px" : "60px" }}
        >
          {formattedHero}
        </span>
        <span className="text-lg text-foreground">{unit}</span>
      </div>
      <p className="text-center text-mobile-caption text-muted-foreground">
        {currentLabel} · {formattedCurrent}
      </p>
    </div>
  );

  return (
    <div className="flex flex-1 flex-col justify-center gap-4 pt-4 pb-2 select-none">
      <div
        className="relative w-full overflow-hidden"
        style={{ height: vertical ? 304 : 232 }}
      >
        <div
          ref={scrollerRef}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-orientation={vertical ? "vertical" : "horizontal"}
          aria-valuemin={ruler.min}
          aria-valuemax={ruler.max}
          aria-valuenow={activeNumber}
          aria-valuetext={`${formattedHero} ${unit}`}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endMouseDrag}
          onPointerCancel={endMouseDrag}
          className={
            vertical
              ? "h-full w-full cursor-grab touch-pan-y overflow-y-auto overscroll-contain active:cursor-grabbing [scrollbar-width:none] [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              : "absolute inset-x-0 bottom-0 h-[84px] w-full cursor-grab touch-pan-x overflow-x-auto overscroll-contain active:cursor-grabbing [scrollbar-width:none] [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          }
        >
          <div
            className="relative"
            style={
              vertical
                ? { height: trackLength + paddingExtent * 2, width: "100%" }
                : { width: trackLength + paddingExtent * 2, height: "100%" }
            }
          >
            {visiblePages.map((page) => (
              <RulerChunk
                key={page}
                ruler={ruler}
                page={page}
                vertical={vertical}
                crossExtent={vertical ? 104 : 80}
                offsetPx={paddingExtent + page * pageLength}
              />
            ))}
          </div>
        </div>

        {/* Fixed center brand marker mirroring apps/mobile theme.green */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bg-brand"
          style={
            vertical
              ? { top: "50%", left: 0, width: 92, height: 2, transform: "translateY(-1px)" }
              : { left: "50%", bottom: 4, width: 2, height: 66, transform: "translateX(-1px)" }
          }
        />

        <div
          className="pointer-events-none absolute"
          style={
            vertical
              ? { left: 112, right: 0, top: "50%", transform: "translateY(-50%)" }
              : { left: 0, right: 0, top: 8 }
          }
        >
          {readout}
        </div>
      </div>

      <p className="text-center text-mobile-caption text-muted-foreground">
        {todayFooter}
      </p>
    </div>
  );
}
