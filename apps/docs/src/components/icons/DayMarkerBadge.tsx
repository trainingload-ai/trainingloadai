import type { ReactNode } from "react";
import {
  InjuredIcon,
  NoteIcon,
  RestIcon,
  SickIcon,
  VacationIcon,
} from "./client-icons";

// Keep in sync with calendarMarkerColors and DAY_MARKER_META in apps/client.
const markers = {
  REST: { Icon: RestIcon, surface: "bg-success-soft text-success" },
  SICK: { Icon: SickIcon, surface: "bg-destructive-soft text-destructive" },
  INJURED: { Icon: InjuredIcon, surface: "bg-warning-soft text-warning" },
  VACATION: { Icon: VacationIcon, surface: "bg-info-soft text-info" },
  NOTE: { Icon: NoteIcon, surface: "bg-load-soft text-load" },
};

export function DayMarkerBadge({
  type,
  children,
}: {
  type: keyof typeof markers;
  children: ReactNode;
}) {
  const { Icon, surface } = markers[type];
  return (
    <span
      data-day-marker={type}
      className={`inline-flex max-w-full items-center gap-2 rounded-control border-0 px-2 py-1 text-caption font-medium md:rounded-md ${surface}`}
    >
      <Icon className="size-3 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </span>
  );
}

// All locales use the same order. The features calendar also includes NOTE.
const markerOrder = ["REST", "SICK", "INJURED", "VACATION", "NOTE"] as const;

export function DayMarkerBadges({ labels }: { labels: readonly string[] }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {markerOrder.map((type, index) =>
        labels[index] ? (
          <DayMarkerBadge key={type} type={type}>
            {labels[index]}
          </DayMarkerBadge>
        ) : null,
      )}
    </span>
  );
}
