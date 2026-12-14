"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { dialogChrome as chrome } from "./dialog-chrome";

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 overflow-hidden overscroll-contain bg-black/35 backdrop-blur-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  showFallbackTitle = true,
  showOverlay = true,
  desktopLayout = "default",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
  showFallbackTitle?: boolean;
  showOverlay?: boolean;
  desktopLayout?: "default" | "workspace";
}) {
  const t = useTranslations("SharedUI");

  return (
    <DialogPortal data-slot="dialog-portal">
      {showOverlay ? <DialogOverlay /> : null}
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-desktop-layout={desktopLayout}
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 grid max-h-[96dvh] w-full max-w-none translate-x-0 translate-y-0 gap-4 overflow-y-auto overscroll-contain rounded-t-popover bg-popover p-4 text-popover-foreground shadow-popover duration-300",
          "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
          "pc:left-[50%] pc:top-[50%] pc:bottom-auto pc:max-h-[85vh] pc:max-w-lg pc:translate-x-[-50%] pc:translate-y-[-50%] pc:rounded-popover pc:duration-200 pc:data-[state=closed]:zoom-out-95 pc:data-[state=open]:zoom-in-95",
          desktopLayout === "workspace" ? "pc:gap-0 pc:p-0" : "pc:p-4",
          chrome.content,
          className,
        )}
        {...props}
      >
        {showFallbackTitle && (
          <DialogPrimitive.Title className="sr-only">
            {t("dialog")}
          </DialogPrimitive.Title>
        )}
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close asChild>
            <DialogDismissButton />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogDismissButton({ className, children, ...props }: React.ComponentProps<"button">) {
  const t = useTranslations("SharedUI");
  return (
    <button
      type="button"
      data-slot="dialog-close"
      className={cn(
        "absolute right-3 top-3 z-20 grid size-11 place-items-center rounded-full bg-muted ring-offset-background transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none pc:right-3 pc:top-3 pc:size-8 pc:rounded-control pc:bg-transparent pc:text-muted-foreground pc:hover:bg-muted",
        chrome.close,
        className,
      )}
      {...props}
    >
      {children ?? <HugeIcon icon={Cancel01Icon} aria-hidden="true" className="size-4" />}
      <span className="sr-only">{t("close")}</span>
    </button>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", chrome.header, className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        chrome.footer,
        className,
      )}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-base leading-none font-semibold", chrome.title, className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogDismissButton,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
