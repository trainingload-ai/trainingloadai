"use client";

import { useId, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Drawer as DrawerPrimitive } from "vaul";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  MobileTopBar,
  MobileTopBarAction,
  mobileSheetCloseActionClassName,
} from "@/components/mobile-app/components/MobileTopBar";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDismissButton,
} from "@/components/ui/dialog";
import { DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";

export function StrengthExercisePickerSheet({
  open,
  mobile,
  onOpenChange,
  onRestoreFocus,
  children,
  nested = true,
  title,
  desktopLayout = "list",
}: {
  desktopLayout?: "list" | "split";
  nested?: boolean;
  title?: string;
  open: boolean;
  mobile: boolean;
  onOpenChange: (open: boolean) => void;
  onRestoreFocus: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("LogStrengthActivityDialog");
  const shared = useTranslations("SharedUI");
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const content = useRef<HTMLDivElement>(null);
  if (!open) return null;
  const DrawerRoot = nested ? DrawerPrimitive.NestedRoot : DrawerPrimitive.Root;
  const Title = mobile ? DrawerTitle : DialogTitle;
  const pageTitle = (
    <Title
      {...(mobile ? { id: titleId } : {})}
      ref={heading}
      tabIndex={-1}
      className="truncate text-base font-semibold outline-none"
    >
      {title ?? t("addExercise")}
    </Title>
  );
  const body = (
    <>
      {mobile ? (
        <MobileTopBar
          placement="sheet"
          titleAs="div"
          title={pageTitle}
          trailing={
            <MobileTopBarAction
              edge="trailing"
              aria-label={shared("close")}
              className={mobileSheetCloseActionClassName}
              data-vaul-no-drag
              onPointerDown={(event) => event.stopPropagation()}
              onPointerUp={(event) => event.stopPropagation()}
              onClick={() => onOpenChange(false)}
            >
              <HugeIcon icon={Cancel01Icon} aria-hidden="true" />
            </MobileTopBarAction>
          }
        />
      ) : (
        <DialogHeader className="relative flex min-h-14 shrink-0 items-center justify-center px-14 pc:items-start pc:justify-start">
          {pageTitle}
          <DialogDismissButton
            aria-label={t("cancel")}
            onClick={() => onOpenChange(false)}
            className="end-2 top-1"
          />
        </DialogHeader>
      )}
      <div
        ref={content}
        className={cn(
          "min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-safe-or-4 pc:pt-3",
          desktopLayout === "split" && "pc:flex pc:overflow-visible pc:p-0",
        )}
      >
        {children}
      </div>
    </>
  );
  const focusHandlers = {
    onOpenAutoFocus: (event: Event) => {
      event.preventDefault();
      (mobile
        ? heading.current
        : content.current?.querySelector("input")
      )?.focus({ preventScroll: true });
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      onRestoreFocus();
    },
  };
  return mobile ? (
    <DrawerRoot open={open} onOpenChange={onOpenChange}>
      <DrawerContent
        {...focusHandlers}
        aria-labelledby={titleId}
        aria-describedby={undefined}
        className="h-[70dvh] max-h-[85dvh] gap-0 overflow-hidden bg-background p-0"
      >
        {body}
      </DrawerContent>
    </DrawerRoot>
  ) : (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...focusHandlers}
        aria-describedby={undefined}
        showCloseButton={false}
        showFallbackTitle={false}
        desktopLayout="workspace"
        className={cn(
          "flex h-[min(36rem,80dvh)] max-w-md flex-col gap-0 overflow-hidden p-0 pc:max-w-md pc:p-0",
          desktopLayout === "split" &&
            "pc:h-[min(40rem,85dvh)] pc:w-[calc(100dvw-3rem)] pc:max-w-[960px]",
        )}
      >
        {body}
      </DialogContent>
    </Dialog>
  );
}
