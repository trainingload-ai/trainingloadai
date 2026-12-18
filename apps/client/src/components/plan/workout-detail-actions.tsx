"use client";

import { useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  Delete02Icon,
  MoreHorizontalIcon,
  PencilEdit02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WorkoutActionConfirm } from "./workout-action-confirm";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

type Action = "delete";

/** A single, confirmed action entry point shared by desktop and mobile details. */
export function WorkoutDetailActions({
  capabilities = {},
  pending = false,
  onEdit,
  onMove,
  onDelete,
  confirmDelete = true,
  deleteDescription,
  contextTrigger,
  onContextOpenChange,
  extraContextItems,
  presentation = "menu",
  trailingAction,
}: {
  capabilities?: Partial<Record<Action | "postpone" | "skip", boolean>>;
  pending?: boolean;
  onEdit?: () => void;
  onPostpone?: () => Promise<boolean | void>;
  onSkip?: () => Promise<boolean | void>;
  onMove?: (trigger?: HTMLElement | null) => void;
  onDelete?: () => void | Promise<boolean | void>;
  confirmDelete?: boolean;
  deleteDescription?: string;
  contextTrigger?: ReactElement;
  onContextOpenChange?: (open: boolean) => void;
  extraContextItems?: React.ReactNode;
  presentation?: "menu" | "capsule";
  trailingAction?: ReactNode;
}) {
  const t = useTranslations("ViewWorkoutDialog");
  const tMove = useTranslations("CalendarMove");
  const [action, setAction] = useState<Action | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const trigger = useRef<HTMLSpanElement>(null);
  const openingDialog = useRef(false);
  const busy = pending || submitting;
  const contextActions = ["move", "delete"] as const;
  const actions = ["edit", ...contextActions] as const;
  const handlers = { delete: onDelete };
  const isAvailable = (key: (typeof actions)[number]) => {
    if (key === "edit") return Boolean(onEdit);
    if (key === "move") return Boolean(onMove);
    return capabilities[key] && Boolean(handlers[key]);
  };
  const available = contextTrigger
    ? contextActions
    : actions.filter(isAvailable);
  const labels = {
    edit: tMove("editWorkout"),
    move: tMove("moveWorkout"),
    delete: t("actionDelete"),
  };
  if (!available.length && presentation !== "capsule")
    return contextTrigger ?? null;
  const selectAction = (key: (typeof actions)[number]) => {
    openingDialog.current = true;
    if (key === "edit") onEdit?.();
    else if (key === "move") onMove?.(trigger.current);
    else if (key === "delete" && !confirmDelete) void onDelete?.();
    else setAction(key);
  };
  const Item = contextTrigger ? ContextMenuItem : DropdownMenuItem;
  const items = available.map((key) => (
    <Item
      key={key}
      disabled={busy || !isAvailable(key)}
      className={
        key === "delete" ? "text-destructive focus:text-destructive" : undefined
      }
      onSelect={() => selectAction(key)}
    >
      {labels[key]}
    </Item>
  ));
  return (
    <>
      {presentation === "capsule" ? (
        <div className="flex justify-center">
          <div className="inline-flex items-center gap-1 rounded-full bg-surface px-2">
            {(["edit", "delete"] as const).map((key) => {
              const icon = key === "edit" ? PencilEdit02Icon : Delete02Icon;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={busy || !isAvailable(key)}
                  onClick={() => selectAction(key)}
                  className={`inline-flex min-h-9 items-center gap-2 rounded-full px-2 text-caption font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-35 pc:h-8 pc:min-h-8 ${key === "delete" ? "text-destructive" : "text-muted-foreground"}`}
                >
                  <HugeIcon icon={icon} className="size-3.5" aria-hidden="true" />
                  {key === "edit" ? t("mobile.modify") : labels[key]}
                </button>
              );
            })}
            {trailingAction}
          </div>
        </div>
      ) : contextTrigger ? (
        <ContextMenu modal={false} onOpenChange={onContextOpenChange}>
          <ContextMenuTrigger
            asChild
            ref={trigger}
            disabled={busy}
            onContextMenu={(event) => event.stopPropagation()}
          >
            {contextTrigger}
          </ContextMenuTrigger>
          <ContextMenuContent
            onClick={(event) => event.stopPropagation()}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (!openingDialog.current)
                trigger.current?.focus({ preventScroll: true });
              openingDialog.current = false;
            }}
          >
            <ContextMenuGroup>{items}</ContextMenuGroup>
            {extraContextItems ? (
              <>
                <ContextMenuSeparator />
                {extraContextItems}
              </>
            ) : null}
          </ContextMenuContent>
        </ContextMenu>
      ) : (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" disabled={busy}>
              <HugeIcon icon={MoreHorizontalIcon} className="mr-2 size-4" />
              {t("moreActions")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">{items}</DropdownMenuContent>
        </DropdownMenu>
      )}
      <WorkoutActionConfirm
        open={action !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setAction(null);
        }}
        title={t("confirmDelete.title")}
        description={deleteDescription ?? t("deleteWorkoutDescription")}
        cancelLabel={t("confirmDelete.cancel")}
        confirmLabel={busy ? t("actionPending") : action ? labels[action] : ""}
        pending={busy}
        destructive={action === "delete"}
        onCloseAutoFocus={
          contextTrigger
            ? (event) => {
                event.preventDefault();
                trigger.current?.focus({ preventScroll: true });
              }
            : undefined
        }
        onConfirm={async () => {
          if (!action || busy || !capabilities[action]) return;
          setSubmitting(true);
          try {
            if ((await handlers[action]?.()) !== false) setAction(null);
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </>
  );
}
