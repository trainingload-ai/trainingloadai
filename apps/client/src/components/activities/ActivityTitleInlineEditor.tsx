"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  Cancel01Icon,
  Loading03Icon,
  RotateLeft01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import {
  updateActivityTitle,
  type UpdateActivityTitleResult,
} from "@/api/activities";
import {
  ACTIVITY_TITLE_MAX_LENGTH,
  type ActivityTitleSource,
} from "@shared/activity-title";
import { syncRenamedActivityCaches } from "@/lib/query-invalidation";
import { cn } from "@/lib/utils";

export type ActivityTitleInlineEditorProps = {
  hashId: string;
  currentActivityName?: string | null;
  currentTitleSource?: ActivityTitleSource | string | null;
  localizedActivityTitle: string;
  usesLinkedWorkoutTitle?: boolean;
  /**
   * Borderless surface contrast:
   * - `"card"` renders a `bg-muted` input on card/page backgrounds.
   * - `"muted"` renders a `bg-card` input on muted/gray containers.
   */
  surfaceVariant?: "card" | "muted";
  onClose: () => void;
  onUpdated?: (result: UpdateActivityTitleResult) => void;
  className?: string;
};

function resolveInitialDraft({
  currentActivityName,
  currentTitleSource,
  localizedActivityTitle,
}: {
  currentActivityName?: string | null;
  currentTitleSource?: ActivityTitleSource | string | null;
  localizedActivityTitle: string;
}): string {
  if (
    currentTitleSource === "USER_CUSTOM" ||
    currentTitleSource === "PROVIDER_CUSTOM"
  ) {
    return currentActivityName?.trim() || localizedActivityTitle;
  }
  return localizedActivityTitle;
}

// The trigger is unmounted while editing. Only the parent can restore focus
// after React commits the replacement button.
export function useTitleEditTrigger(editing: boolean) {
  const trigger = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  React.useLayoutEffect(() => {
    if (wasEditing.current && !editing && document.activeElement === document.body) {
      trigger.current?.focus({ preventScroll: true });
    }
    wasEditing.current = editing;
  }, [editing]);
  return trigger;
}

export function ActivityTitleInlineEditor({
  hashId,
  currentActivityName,
  currentTitleSource,
  localizedActivityTitle,
  usesLinkedWorkoutTitle = false,
  surfaceVariant = "card",
  onClose,
  onUpdated,
  className,
}: ActivityTitleInlineEditorProps) {
  const t = useTranslations("ActivityTitle.rename");
  const queryClient = useQueryClient();
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const [draft, setDraft] = useState(() =>
    resolveInitialDraft({
      currentActivityName,
      currentTitleSource,
      localizedActivityTitle,
    }),
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"save" | "reset" | null>(
    null,
  );

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.select();
  }, []);

  const mutation = useMutation({
    mutationFn: (nextTitle: string | null) =>
      updateActivityTitle(hashId, nextTitle),
    onSuccess: async (result, submittedTitle) => {
      const wasReset =
        submittedTitle === null || submittedTitle.trim().length === 0;
      await syncRenamedActivityCaches(queryClient, hashId, result);
      toast.success(wasReset ? t("resetSuccess") : t("saved"));
      setErrorMessage(null);
      setPendingAction(null);
      onUpdated?.(result);
      onClose();
    },
    onError: (error: Error) => {
      setPendingAction(null);
      setErrorMessage(error.message?.trim() || t("failed"));
    },
  });

  const handleCancel = () => {
    if (mutation.isPending) return;
    setErrorMessage(null);
    onClose();
  };

  const submitDraft = () => {
    if (mutation.isPending || !hashId) return;
    const trimmed = draft.trim();
    if (trimmed.length > ACTIVITY_TITLE_MAX_LENGTH) {
      setErrorMessage(t("tooLong", { max: ACTIVITY_TITLE_MAX_LENGTH }));
      return;
    }
    setErrorMessage(null);
    if (trimmed.length === 0) {
      setPendingAction("reset");
      mutation.mutate(null);
      return;
    }
    if (
      currentTitleSource === "USER_CUSTOM" &&
      trimmed === (currentActivityName?.trim() ?? "")
    ) {
      onClose();
      return;
    }
    setPendingAction("save");
    mutation.mutate(trimmed);
  };

  const handleResetDefault = () => {
    if (mutation.isPending || !hashId) return;
    setErrorMessage(null);
    setPendingAction("reset");
    mutation.mutate(null);
  };

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitDraft();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      // Guard CJK/IME confirmation keystrokes (including Safari keyCode 229).
      if (event.nativeEvent.isComposing || event.keyCode === 229) {
        return;
      }
      submitDraft();
    }
  };

  const describedBy =
    [usesLinkedWorkoutTitle ? hintId : null, errorMessage ? errorId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <form
      data-activity-title-editor=""
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        handleCancel();
      }}
      onSubmit={handleFormSubmit}
      noValidate
      className={cn("flex w-full min-w-0 flex-col gap-2", className)}
    >
      <label htmlFor={inputId} className="sr-only">
        {t("inputLabel")}
      </label>
      {usesLinkedWorkoutTitle ? (
        <p id={hintId} className="text-caption text-muted-foreground">
          {t("linkedWorkoutHint")}
        </p>
      ) : null}
      <input
        id={inputId}
        ref={inputRef}
        type="text"
        value={draft}
        maxLength={ACTIVITY_TITLE_MAX_LENGTH}
        disabled={mutation.isPending}
        placeholder={t("placeholder")}
        aria-invalid={errorMessage ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => {
          setDraft(event.target.value);
          if (errorMessage) setErrorMessage(null);
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          "h-8 w-full min-w-0 rounded-control border-0 px-3 text-body font-medium text-foreground placeholder:text-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
          surfaceVariant === "muted" ? "bg-card" : "bg-muted",
        )}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="submit"
          size="sm"
          disabled={mutation.isPending}
          className="h-7 gap-1 px-2.5 text-caption"
        >
          {mutation.isPending && pendingAction === "save" ? (
            <HugeIcon
              icon={Loading03Icon}
              aria-hidden="true"
              className="size-3.5 animate-spin"
            />
          ) : (
            <HugeIcon icon={Tick02Icon} aria-hidden="true" className="size-3.5" />
          )}
          <span>
            {mutation.isPending && pendingAction === "save"
              ? t("saving")
              : t("save")}
          </span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={mutation.isPending}
          onClick={handleCancel}
          className="h-7 gap-1 px-2 text-caption text-muted-foreground hover:text-foreground"
        >
          <HugeIcon icon={Cancel01Icon} aria-hidden="true" className="size-3.5" />
          <span>{t("cancel")}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={mutation.isPending}
          onClick={handleResetDefault}
          className="h-7 gap-1 px-2 text-caption text-muted-foreground hover:text-foreground"
        >
          {mutation.isPending && pendingAction === "reset" ? (
            <HugeIcon
              icon={Loading03Icon}
              aria-hidden="true"
              className="size-3.5 animate-spin"
            />
          ) : (
            <HugeIcon
              icon={RotateLeft01Icon}
              aria-hidden="true"
              className="size-3.5"
            />
          )}
          <span>{t("resetDefault")}</span>
        </Button>
      </div>
      {errorMessage ? (
        <p id={errorId} role="alert" className="text-caption text-destructive">
          {errorMessage}
        </p>
      ) : null}
    </form>
  );
}
