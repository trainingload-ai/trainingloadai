"use client";

import { useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

// A software keyboard can shrink and pan the visual viewport without resizing dvh.
function fitVisibleViewport(node: HTMLDivElement | null) {
  const viewport = window.visualViewport;
  if (!node || !viewport) return;
  const update = () => {
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    node.style.setProperty("--sheet-bottom", `${inset}px`);
    node.style.setProperty("--sheet-height", `${viewport.height}px`);
  };
  update();
  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  return () => {
    viewport.removeEventListener("resize", update);
    viewport.removeEventListener("scroll", update);
  };
}

export function MobileFieldSheet({
  title, trigger, children, pending, valid, error, onCancel, onSave,
}: {
  title: string;
  trigger: HTMLButtonElement;
  children: ReactNode;
  pending: boolean;
  valid: boolean;
  error?: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  const t = useTranslations("UserProfile");
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onCancel(); }}>
      <DialogContent
        ref={fitVisibleViewport}
        showCloseButton={false}
        showFallbackTitle={false}
        aria-describedby={undefined}
        className="bottom-[var(--sheet-bottom,0px)] flex max-h-[min(92dvh,var(--sheet-height,92dvh))] flex-col gap-0 overflow-hidden bg-background p-0 text-foreground pc:p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          heading.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (trigger.isConnected) trigger.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <DialogTitle ref={heading} tabIndex={-1} className="shrink-0 text-balance px-safe-or-4 py-3 text-center text-mobile-headline font-semibold outline-none">
          {title}
        </DialogTitle>
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && !pending) onSave();
          }}
        >
          <div inert={pending} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain scroll-pb-4 px-safe-or-4 pb-1">
            {children}
          </div>
          <footer className="shrink-0 space-y-2 px-safe-or-4 pt-3 pb-safe-or-4">
            {error ? <p role="alert" className="text-mobile-body text-destructive">{error}</p> : null}
            <div className="grid grid-cols-2 gap-3">
              <button type="button" data-tap-feedback="false" disabled={pending} onClick={onCancel} className="h-12 rounded-control-lg bg-muted text-mobile-subtitle font-medium transition-colors motion-reduce:transition-none active:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
                {t("common.cancel")}
              </button>
              <button type="submit" data-tap-feedback="false" disabled={pending || !valid} className="h-12 rounded-control-lg bg-primary text-mobile-subtitle font-semibold text-primary-foreground transition-opacity motion-reduce:transition-none active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45">
                {pending ? t("saving") : t("save")}
              </button>
            </div>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}
