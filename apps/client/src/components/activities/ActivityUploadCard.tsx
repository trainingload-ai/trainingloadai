"use client";

import { useGuestAccessText } from "@deployment/managed-ui";

import { FileUploadIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { LazyFileUploadDialog } from "./LazyFileUploadDialog";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

type ActivityUploadCardProps = {
  cardTitle: string;
  description: string;
  buttonLabel: string;
  maxFiles?: number;
  onUploaded?: () => void;
  skipProgressAfterUpload?: boolean;
};

export function ActivityUploadCard({
  cardTitle,
  description,
  buttonLabel,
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
            className="mt-3 inline-flex h-8 w-full max-w-[220px] items-center justify-center rounded-control bg-primary px-3 text-mobile-caption font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 pc:text-xs"
          >
            {buttonLabel}
          </button>
        }
      />
    </div>
  );
}
