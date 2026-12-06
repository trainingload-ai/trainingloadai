"use client";

import { useId, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Textarea } from "@/components/ui/textarea";

/** Shared by the workout dialog and the independent draft sidebar. */
export function WorkoutDetailContent({
  sportLabel,
  notes,
  text,
  loading,
  preview,
  children,
}: {
  sportLabel: string;
  notes?: string | null;
  text?: string | null;
  loading?: boolean;
  preview: ReactNode;
  children?: ReactNode;
}) {
  const t = useTranslations("ViewWorkoutDialog");
  const id = useId();
  return (
    <div className="@container/workout-detail min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="font-medium">{t("sportTypeLabel")}</span>
        <span className="text-muted-foreground">{sportLabel}</span>
      </div>
      <div className="grid min-w-0 gap-4 @[40rem]/workout-detail:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor={`${id}-notes`} className="text-sm font-medium">
            {t("notesLabel")}
          </label>
          <Textarea
            id={`${id}-notes`}
            value={notes || ""}
            readOnly
            placeholder={t("notesPlaceholder")}
            className="min-h-24 flex-1 resize-none rounded-control border-0 bg-surface px-3 py-3"
          />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor={`${id}-rules`} className="text-sm font-medium">
            {t("rulesLabel")}
          </label>
          <Textarea
            id={`${id}-rules`}
            value={text || ""}
            readOnly
            placeholder={t("rulesPlaceholder")}
            className="h-32 resize-none rounded-control border-0 bg-surface px-3 py-3"
          />
          {loading ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t("loading")}
            </p>
          ) : null}
          {preview ? (
            <div className="overflow-hidden rounded-control bg-surface p-3">
              {preview}
            </div>
          ) : null}
        </div>
      </div>
      {children}
    </div>
  );
}
