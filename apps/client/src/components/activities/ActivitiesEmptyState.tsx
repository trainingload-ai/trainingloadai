"use client";

import { ActivityUploadCard } from "@/components/activities/ActivityUploadCard";

type ActivitiesEmptyStateProps = {
  title: string;
  description: string;
  uploadCardTitle: string;
  uploadDescription: string;
  uploadButtonLabel: string;
  onUploaded?: () => void;
};

export function ActivitiesEmptyState({
  title,
  description,
  uploadCardTitle,
  uploadDescription,
  uploadButtonLabel,
  onUploaded,
}: ActivitiesEmptyStateProps) {
  return (
    <div className="rounded-surface bg-surface p-5">
      <div className="text-subheading font-semibold text-foreground">{title}</div>
      <p className="mt-1 text-body leading-5 text-muted-foreground">
        {description}
      </p>
      <div className="mt-4 hidden lg:block">
        <ActivityUploadCard
          cardTitle={uploadCardTitle}
          description={uploadDescription}
          buttonLabel={uploadButtonLabel}
          onUploaded={onUploaded}
        />
      </div>
    </div>
  );
}
