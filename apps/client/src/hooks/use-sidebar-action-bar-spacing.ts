"use client";

import { useLayoutEffect, useState } from "react";

/** Keep scrollable content clear of wrapping actions and inline errors. */
export function useSidebarActionBarSpacing() {
  const [actionBar, setActionBar] = useState<HTMLElement | null>(null);
  const [paddingBottom, setPaddingBottom] = useState(56);
  useLayoutEffect(() => {
    if (!actionBar) return;
    const measure = () =>
      setPaddingBottom(
        Math.ceil(actionBar.getBoundingClientRect().height) + 16,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(actionBar);
    return () => observer.disconnect();
  }, [actionBar]);
  return { actionBarRef: setActionBar, paddingBottom };
}
