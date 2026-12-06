"use client";

import {
  createContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

type MobileSheetPage = {
  title: string;
  content: ReactNode;
  returnFocusKey: string;
};
type MobileSheetNavigation = {
  openPage: (page: MobileSheetPage) => void;
  back: () => void;
  close: () => void;
};

export const MobileSheetNavigationContext =
  createContext<MobileSheetNavigation | null>(null);

export function useMobileSheetNavigation({
  open,
  resetKey,
  onClose,
}: {
  open: boolean;
  resetKey?: string;
  onClose: () => void;
}) {
  const [page, setPage] = useState<MobileSheetPage | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const previousPage = useRef<MobileSheetPage | null>(null);
  useEffect(() => setPage(null), [open, resetKey]);
  useLayoutEffect(() => {
    const returningFrom = previousPage.current;
    previousPage.current = page;
    const content = contentRef.current;
    if (!open || page || !returningFrom || !content) return;
    const restoreFocus = () => {
      const trigger = Array.from(
        content.querySelectorAll<HTMLButtonElement>(
          "[data-sheet-page-trigger]",
        ),
      ).find(
        (button) =>
          button.dataset.sheetPageTrigger === returningFrom.returnFocusKey &&
          !button.disabled,
      );
      if (!trigger) return false;
      trigger.focus({ preventScroll: true });
      return true;
    };
    if (restoreFocus()) return;
    // Returning content may need to reload before its trigger is available.
    const observer = new MutationObserver(() => {
      if (restoreFocus()) observer.disconnect();
    });
    observer.observe(content, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled"],
    });
    return () => observer.disconnect();
  }, [open, page]);
  return {
    page,
    contentRef,
    controls: { openPage: setPage, back: () => setPage(null), close: onClose },
  };
}
