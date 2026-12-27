import { useRef, useState, type PointerEvent } from "react";
import { axisValue, type AxisKey } from "../fit-chart-axis";
import type { ChartLoader, FitRecordTrendPoint } from "../fit-view-model";

type Drag = { id: number; startX: number; from: number; moved: boolean };
type Selection = { from: number; to: number };

export type ChartZoomCallbacks = {
  onZoomApplied?: (info: { axis: AxisKey; method: "drag" | "keyboard" }) => void;
  onZoomFailed?: (info: { axis: AxisKey }) => void;
};

export function useChartZoom(
  loadChart: ChartLoader,
  axis: AxisKey,
  callbacks?: ChartZoomCallbacks,
) {
  const [windowPoints, setWindowPoints] = useState<
    FitRecordTrendPoint[] | null
  >(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [touchZoom, setTouchZoom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const serial = useRef(0);
  const drag = useRef<Drag | null>(null);

  function cancel() {
    drag.current = null;
    setSelection(null);
  }

  function reset() {
    ++serial.current;
    cancel();
    setBusy(false);
    setFailed(false);
    setWindowPoints(null);
  }

  async function zoom(
    from: number,
    to: number,
    method: "drag" | "keyboard" = "drag",
  ) {
    cancel();
    if (from === to || (axis === "elapsed" && Math.abs(to - from) < 1)) return;
    const request = ++serial.current;
    setBusy(true);
    setFailed(false);
    try {
      const points = await loadChart({ axis, from, to });
      if (request !== serial.current || points.length < 2) return;
      const first = axisValue(points[0], axis);
      if (points.some((p) => axisValue(p, axis) !== first)) {
        setWindowPoints(points);
        callbacks?.onZoomApplied?.({ axis, method });
      }
    } catch {
      if (request === serial.current) {
        setFailed(true);
        callbacks?.onZoomFailed?.({ axis });
      }
    } finally {
      if (request === serial.current) setBusy(false);
    }
  }

  function begin(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.pointerType === "touch" && !touchZoom) return;
    const rect = e.currentTarget.getBoundingClientRect();
    drag.current = {
      id: e.pointerId,
      startX: e.clientX,
      from: (e.clientX - rect.left) / rect.width,
      moved: false,
    };
  }

  function update(e: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.id !== e.pointerId) return false;
    const rect = e.currentTarget.getBoundingClientRect();
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    ) {
      cancel();
      return true;
    }
    if (Math.abs(e.clientX - current.startX) > 5) current.moved = true;
    if (current.moved)
      setSelection({
        from: current.from,
        to: (e.clientX - rect.left) / rect.width,
      });

    return current.moved;
  }

  function finish(e: PointerEvent<HTMLDivElement>, start: number, end: number) {
    const current = drag.current;
    if (!current || current.id !== e.pointerId) return;
    const { left, width, top, bottom, right } =
      e.currentTarget.getBoundingClientRect();
    cancel();
    if (
      e.clientX < left ||
      e.clientX > right ||
      e.clientY < top ||
      e.clientY > bottom
    )
      return;
    if (Math.abs(e.clientX - current.startX) <= 5)
      return current.moved ? undefined : "tap";
    void zoom(
      start + (end - start) * current.from,
      start + ((end - start) * (e.clientX - left)) / width,
      "drag",
    );
  }

  return {
    windowPoints,
    selection,
    touchZoom,
    setTouchZoom,
    busy,
    failed,
    cancel,
    reset,
    zoom,
    begin,
    update,
    finish,
  };
}
