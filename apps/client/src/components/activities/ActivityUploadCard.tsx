"use client";

import { useGuestAccessText } from "@deployment/managed-ui";

import { FileUploadIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { LazyFileUploadDialog } from "./LazyFileUploadDialog";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

import { cn } from "@/lib/utils";

type ActivityUploadCardProps = {
  cardTitle: string;
  description: string;
  buttonLabel: string;
  buttonVariant?: "default" | "secondary";
  maxFiles?: number;
  onUploaded?: () => void;
  skipProgressAfterUpload?: boolean;
};

export function ActivityUploadCard({
  cardTitle,
  description,
  buttonLabel,
  buttonVariant = "default",
  maxFiles,
  onUploaded,
  skipProgressAfterUpload,
}: ActivityUploadCardProps) {
  const publicDemo = usePublicDemo();
  const demoText = useGuestAccessText();

  return (
    <div className="rounded-card bg-card p-4 text-center shadow-card">
      <HugeIcon icon={FileUploadIcon} className="mx-auto h-6 w-6 text-muted-foreground" />
      <div className="mt-2 text-body font-semibold">{cardTitle}</div>
      <p className="mt-1 text-mobile-caption pc:text-caption leading-5 text-muted-foreground">
        {description}
      </p>
      <LazyFileUploadDialog
        disabled={publicDemo.active}
        maxFiles={maxFiles}
        onUploaded={onUploaded}
        skipProgressAfterUpload={skipProgressAfterUpload}
        trigger={
          <button
            type="button"
            disabled={publicDemo.active}
            title={publicDemo.active ? demoText("readOnlyAction") : undefined}
            className={cn(
              "mt-3 inline-flex h-8 w-full max-w-[220px] items-center justify-center rounded-control px-3 text-mobile-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 pc:text-xs",
              buttonVariant === "secondary"
                ? "bg-secondary text-secondary-foreground hover:bg-muted"
                : "bg-primary text-primary-foreground hover:opacity-90",
            )}
          >
            {buttonLabel}
          </button>
        }
      />
    </div>
  );
}
