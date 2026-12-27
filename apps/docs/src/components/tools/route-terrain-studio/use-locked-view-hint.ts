import { useEffect, useRef, useState, type PointerEvent } from "react";

type StartPoint = { x: number; y: number };

export function useLockedViewHint(
  locked: boolean,
  onHintShown?: () => void,
) {
  const [visible, setVisible] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const pointers = useRef(new Map<number, StartPoint>());
  const handled = useRef(false);
  const onHintShownRef = useRef(onHintShown);
  const reportedInLockRef = useRef(false);

  useEffect(() => {
    onHintShownRef.current = onHintShown;
  }, [onHintShown]);

  useEffect(() => {
    if (!locked) {
      reportedInLockRef.current = false;
    }
  }, [locked]);

  function dismiss() {
    window.clearTimeout(timer.current);
    pointers.current.clear();
    setVisible(false);
  }

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function hint() {
    handled.current = true;
    setVisible(true);
    if (!reportedInLockRef.current) {
      reportedInLockRef.current = true;
      onHintShownRef.current?.();
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setVisible(false), 1600);
  }

  function onPointerDown(e: PointerEvent) {
    if (!locked) return;
    if (e.isPrimary) {
      pointers.current.clear();
      handled.current = false;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  function onPointerMove(e: PointerEvent) {
    const start = pointers.current.get(e.pointerId);
    if (!locked || !start || handled.current || !e.buttons) return;
    const dx = Math.abs(e.clientX - start.x);
    const dy = Math.abs(e.clientY - start.y);
    if (Math.max(dx, dy) < 10) return;
    // Let the browser own vertical touch scrolling, including its pointercancel.
    if (e.pointerType === "touch" && pointers.current.size === 1 && dy >= dx) {
      handled.current = true;
      return;
    }
    hint();
  }

  function onPointerUp(e: PointerEvent) {
    const start = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (!locked || !start || handled.current) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 10) hint();
  }

  function cancel(e: PointerEvent) {
    pointers.current.delete(e.pointerId);
  }

  return {
    visible: locked && visible,
    dismiss,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
    },
  };
}
