"use client";

import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import {
  BELOW_PC_MEDIA_QUERY,
  MOBILE_MEDIA_QUERY,
  useMobileOnlyOpen,
} from "@/hooks/use-mobile";
import {
  MobileTopBar,
  MobileTopBarAction,
  mobileSheetCloseActionClassName,
} from "./MobileTopBar";
import {
  MobileSheetNavigationContext,
  useMobileSheetNavigation,
} from "./mobile-sheet-navigation";

export function MobileSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  leading,
  trailing,
  fullScreen = false,
  contentClassName,
  contentPadding = "default",
  backgroundVariant = "default",
  viewportScope = "mobile",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  fullScreen?: boolean;
  contentClassName?: string;
  contentPadding?: "default" | "none";
  backgroundVariant?: "default" | "grouped";
  viewportScope?: "mobile" | "below-pc";
}) {
  const t = useTranslations("SharedUI");
  const mobileOpen = useMobileOnlyOpen(
    open,
    onOpenChange,
    viewportScope === "below-pc" ? BELOW_PC_MEDIA_QUERY : MOBILE_MEDIA_QUERY,
  );
  const navigation = useMobileSheetNavigation({
    open: mobileOpen,
    resetKey: typeof title === "string" ? title : undefined,
    onClose: () => onOpenChange(false),
  });
  return (
    <Drawer
      open={mobileOpen}
      onOpenChange={onOpenChange}
      shouldScaleBackground={false}
    >
      <MobileSheetNavigationContext.Provider value={navigation.controls}>
        <DrawerContent
          ref={navigation.contentRef}
          {...(navigation.page
            ? {
                "aria-label": navigation.page.title,
                "aria-labelledby": undefined,
              }
            : {})}
          className={cn(
            "max-h-[96dvh] rounded-t-2xl",
            fullScreen ? "h-[96dvh]" : "h-[55dvh]",
            backgroundVariant === "grouped" && "bg-background text-foreground",
            className,
          )}
        >
          {!navigation.page ? (
            <DrawerHeader className="shrink-0 p-0 text-left">
              <MobileTopBar
                placement="sheet"
                titleAs="div"
                title={<DrawerTitle className="truncate">{title}</DrawerTitle>}
                subtitle={description}
                leading={leading}
                trailing={
                  trailing ?? (
                    <MobileTopBarAction
                      data-vaul-no-drag
                      onPointerDown={(event) => event.stopPropagation()}
                      onPointerUp={(event) => event.stopPropagation()}
                      onClick={() => onOpenChange(false)}
                      aria-label={t("close")}
                      className={mobileSheetCloseActionClassName}
                    >
                      <HugeIcon icon={Cancel01Icon} className="size-[18px]" aria-hidden="true" />
                    </MobileTopBarAction>
                  )
                }
              />
              <DrawerDescription className="sr-only">
                {description ?? title}
              </DrawerDescription>
            </DrawerHeader>
          ) : null}
          <div
            className={cn(
              "min-h-0 flex-1 overflow-y-auto overscroll-contain",
              navigation.page || contentPadding === "none"
                ? "p-0"
                : "px-safe-or-3 py-3",
              navigation.page ? "flex overflow-hidden" : contentClassName,
            )}
          >
            {navigation.page?.content ?? children}
          </div>
        </DrawerContent>
      </MobileSheetNavigationContext.Provider>
    </Drawer>
  );
}
