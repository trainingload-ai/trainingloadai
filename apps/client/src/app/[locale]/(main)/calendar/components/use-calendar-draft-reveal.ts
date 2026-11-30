import { useEffect, useRef, useState } from "react";
import type {
  CalendarEditDraft,
  CalendarDraftEntry,
} from "./calendar-edit-draft";

type View = {
  draft: CalendarEditDraft | null;
  focusDate?: string;
  pending: boolean;
};
const focusDate = (entry: CalendarDraftEntry) =>
  entry.kind === "DELETE" || entry.kind === "SKIP"
    ? (entry.before.scheduledDate ?? undefined)
    : (entry.after.scheduledDate ?? undefined);
/** Animate accepted deltas, including a second operation on the same course IDs. */
export function useCalendarDraftReveal(
  incoming: CalendarEditDraft | null,
  arranging: boolean,
  loaded: boolean,
) {
  const shown = useRef<CalendarEditDraft | null>(null);
  const identity = useRef<string | undefined>(undefined);
  const initialized = useRef(false);
  const [view, setView] = useState<View>({ draft: null, pending: false });
  useEffect(() => {
    if (!loaded) return;
    const changedIdentity = incoming?.batchId !== identity.current;
    identity.current = incoming?.batchId;
    if (!initialized.current || changedIdentity || !incoming) {
      initialized.current = true;
      shown.current =
        arranging && incoming ? { ...incoming, entries: {} } : incoming;
      setView({ draft: shown.current, pending: false, focusDate:shown.current && Object.values(shown.current.entries)[0] ? focusDate(Object.values(shown.current.entries)[0]) : undefined });
      if (!arranging || !incoming) return;
    }
    const target = incoming!;
    const visible = { ...(shown.current?.entries ?? {}) };
    for (const id of Object.keys(visible))
      if (!target.entries[id]) delete visible[id];
    const changes = Object.entries(target.entries).filter(
      ([id, entry]) => JSON.stringify(visible[id]) !== JSON.stringify(entry),
    );
    if (!changes.length) {
      shown.current = { ...target, entries: visible };
      setView((v) => ({ ...v, draft: shown.current, pending: false }));
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      shown.current = target;
      setView({
        draft: target,
        focusDate: focusDate(changes.at(-1)![1]),
        pending: false,
      });
      return;
    }
    shown.current = { ...target, entries: visible };
    setView((v) => ({ ...v, draft: shown.current, pending: true }));
    const timer = setInterval(() => {
      const [id, entry] = changes.shift()!;
      shown.current = {
        ...target,
        entries: { ...shown.current?.entries, [id]: entry },
      };
      setView({
        draft: shown.current,
        focusDate: focusDate(entry),
        pending: changes.length > 0,
      });
      if (!changes.length) clearInterval(timer);
    }, 140);
    return () => clearInterval(timer);
  }, [incoming, arranging, loaded]);
  return view;
}
