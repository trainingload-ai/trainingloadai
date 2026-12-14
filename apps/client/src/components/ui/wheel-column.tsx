"use client";

import { useEffect, useId, useLayoutEffect, useRef } from "react";

export function WheelColumn({
  value,
  options,
  label,
  format = String,
  onChange,
  size = "default",
}: {
  value: number;
  options: number[];
  label: string;
  format?: (value: number) => string;
  onChange: (value: number) => void;
  size?: "default" | "sm";
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const lastReported = useRef<number | null>(null);
  const latestChange = useRef(onChange);
  useLayoutEffect(() => {
    latestChange.current = onChange;
  }, [onChange]);
  useLayoutEffect(() => {
    if (ref.current && value !== lastReported.current) {
      ref.current.scrollTo({
        top: Math.max(0, options.indexOf(value)) * 44,
        behavior: "instant",
      });
      lastReported.current = value;
    }
  });
  const report = (next: number) => {
    if (lastReported.current === next) return;
    lastReported.current = next;
    latestChange.current(next);
  };
  useEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;
    const select = (element: Element | null | undefined) => {
      const option = element as HTMLElement | null;
      const raw = option?.dataset.value;
      const index = Number(option?.dataset.index);
      // Ignore snap/observer notifications queued before the opening position was restored.
      if (raw !== undefined && Math.abs(scroller.scrollTop - index * 44) < 2)
        report(Number(raw));
    };
    if ("onscrollsnapchange" in HTMLElement.prototype) {
      const onSnap = (event: Event) =>
        select(
          (event as Event & { snapTargetBlock?: Element }).snapTargetBlock,
        );
      scroller.addEventListener("scrollsnapchange", onSnap);
      return () => scroller.removeEventListener("scrollsnapchange", onSnap);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const centered = entries.find((entry) => entry.intersectionRatio > 0.5);
        if (centered) select(centered.target);
      },
      { root: scroller, rootMargin: "-88px 0px", threshold: [0.51, 1] },
    );
    scroller
      .querySelectorAll("[data-value]")
      .forEach((option) => observer.observe(option));
    return () => observer.disconnect();
  }, []);
  const choose = (next: number) => {
    report(next);
    ref.current?.scrollTo({
      top: options.indexOf(next) * 44,
      behavior: "instant",
    });
  };
  return (
    <div
      ref={ref}
      role="listbox"
      aria-label={label}
      aria-activedescendant={`${id}-${value}`}
      tabIndex={0}
      className="h-[220px] min-w-0 flex-1 snap-y snap-mandatory overflow-y-auto overscroll-contain py-[88px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      onKeyDown={(event) => {
        const index = options.indexOf(value);
        const next =
          event.key === "ArrowDown"
            ? index + 1
            : event.key === "ArrowUp"
              ? index - 1
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? options.length - 1
                  : null;
        if (next === null) return;
        event.preventDefault();
        choose(options[Math.max(0, Math.min(options.length - 1, next))]);
      }}
    >
      {options.map((option, index) => (
        <button
          key={option}
          id={`${id}-${option}`}
          data-value={option}
          data-index={index}
          type="button"
          role="option"
          tabIndex={-1}
          aria-selected={option === value}
          style={size === "sm" ? { fontSize: "0.875rem" } : undefined}
          className={`flex h-11 w-full shrink-0 snap-center items-center justify-center rounded-control px-1 text-base tabular-nums ${option === value ? "bg-muted font-semibold text-foreground" : "text-muted-foreground"}`}
          onClick={() => choose(option)}
        >
          {format(option)}
        </button>
      ))}
    </div>
  );
}
