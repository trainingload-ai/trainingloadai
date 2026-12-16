"use client";

import { useRef, type ReactNode } from "react";
import { ArrowLeft01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";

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

export type MobileFieldSheetSecondaryAction = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
};

export function MobileFieldSheet({
  title,
  trigger,
  children,
  footerContent,
  secondaryAction,
  onBack,
  backLabel,
  showSave = true,
  saveLabel,
  pending,
  valid,
  error,
  onCancel,
  onSave,
  bodyClassName,
}: {
  title: string;
  trigger: HTMLButtonElement;
  children: ReactNode;
  footerContent?: ReactNode;
  secondaryAction?: MobileFieldSheetSecondaryAction;
  onBack?: () => void;
  backLabel?: string;
  showSave?: boolean;
  saveLabel?: string;
  pending: boolean;
  valid: boolean;
  error?: string;
  onCancel: () => void;
  onSave: () => void;
  bodyClassName?: string;
}) {
  const t = useTranslations("UserProfile");
  const heading = useRef<HTMLHeadingElement>(null);
  const hasFooter = Boolean(footerContent || error || showSave || secondaryAction);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onCancel(); }}>
      <DialogContent
        ref={fitVisibleViewport}
        showCloseButton={false}
        showFallbackTitle={false}
        aria-describedby={undefined}
        className="bottom-[var(--sheet-bottom,0px)] flex max-h-[min(92dvh,var(--sheet-height,92dvh))] flex-col gap-0 overflow-hidden rounded-t-surface bg-background p-0 text-foreground pc:p-0"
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
        <header className="grid shrink-0 grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 px-safe-or-4 pt-4 pb-3">
          <div className="flex items-center justify-start">
            {onBack ? (
              <button
                type="button"
                data-tap-feedback="false"
                disabled={pending}
                aria-label={backLabel ?? t("common.cancel")}
                onClick={onBack}
                className="grid size-9 place-items-center rounded-full bg-muted text-foreground transition-opacity motion-reduce:transition-none active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45"
              >
                <HugeIcon icon={ArrowLeft01Icon} className="size-5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <DialogTitle
            ref={heading}
            tabIndex={-1}
            className="min-w-0 truncate text-center text-mobile-headline font-semibold text-foreground outline-none"
          >
            {title}
          </DialogTitle>
          <div className="flex items-center justify-end">
            <button
              type="button"
              data-tap-feedback="false"
              disabled={pending}
              aria-label={t("common.cancel")}
              onClick={onCancel}
              className="grid size-9 place-items-center rounded-full bg-muted text-foreground transition-opacity motion-reduce:transition-none active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45"
            >
              <HugeIcon icon={Cancel01Icon} className="size-[18px]" aria-hidden="true" />
            </button>
          </div>
        </header>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (showSave && valid && !pending) onSave();
          }}
        >
          <div
            inert={pending}
            className={cn(
              "flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain scroll-pb-4 px-safe-or-4 pt-1 pb-2",
              bodyClassName,
            )}
          >
            {children}
          </div>

          {hasFooter ? (
            <footer className="shrink-0 space-y-3 px-safe-or-4 pt-2 pb-safe-or-4">
              {footerContent}
              {error ? (
                <p role="alert" className="px-1 text-mobile-control text-destructive">
                  {error}
                </p>
              ) : null}
              {showSave || secondaryAction ? (
                <div className="flex flex-col gap-3">
                  {showSave ? (
                    <button
                      type="submit"
                      data-tap-feedback="false"
                      disabled={pending || !valid}
                      className="h-12 w-full rounded-control-lg bg-primary text-mobile-headline font-semibold text-primary-foreground transition-opacity motion-reduce:transition-none active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45"
                    >
                      {pending ? t("saving") : (saveLabel ?? t("save"))}
                    </button>
                  ) : null}
                  {secondaryAction ? (
                    <button
                      type="button"
                      data-tap-feedback="false"
                      disabled={secondaryAction.disabled || pending}
                      onClick={secondaryAction.onPress}
                      className="h-12 w-full rounded-control-lg bg-secondary text-mobile-subtitle font-medium text-secondary-foreground transition-opacity motion-reduce:transition-none active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45"
                    >
                      {secondaryAction.label}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </footer>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}
