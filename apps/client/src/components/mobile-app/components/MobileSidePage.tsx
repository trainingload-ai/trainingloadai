"use client";

import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";
import { MobilePushSidePage } from "./MobilePushSidePage";
import { MobileTopBar, MobileTopBarAction } from "./MobileTopBar";

export function MobileSidePage({
  open,
  onOpenChange,
  title,
  description,
  children,
  leading,
  trailing,
  contentClassName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  contentClassName?: string;
}) {
  const t = useTranslations("SharedUI");
  const titleId = useId();
  const descriptionId = useId();

  return (
    <MobilePushSidePage
      open={open}
      onOpenChange={onOpenChange}
      className="flex flex-col overflow-hidden p-0"
      role="dialog"
      ariaLabelledBy={titleId}
      ariaDescribedBy={descriptionId}
    >
      <MobileTopBar
        placement="inline"
        titleAs="h2"
        title={title}
        subtitle={description}
        titleId={titleId}
        descriptionId={descriptionId}
        leading={leading ?? (
          <MobileTopBarAction aria-label={t("close")} onClick={() => onOpenChange(false)}>
            <HugeIcon icon={ArrowLeft01Icon} aria-hidden="true" />
          </MobileTopBarAction>
        )}
        trailing={trailing}
        className="tablet:block"
      />
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-background px-3 py-2",
          contentClassName,
        )}
      >
        {children}
      </div>
    </MobilePushSidePage>
  );
}
