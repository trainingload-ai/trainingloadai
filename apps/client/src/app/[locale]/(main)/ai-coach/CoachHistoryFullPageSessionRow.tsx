"use client";

import type { ReactNode } from "react";
import {
  Delete02Icon,
  PencilEdit02Icon,
  PinIcon,
  PinOffIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Item, ItemContent } from "@/components/ui/item";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { CoachSessionListItem } from "@/api/ai-coach";

function HistoryRowIconButton({
  ariaLabel,
  children,
  className,
  disabled,
  onClick,
}: {
  ariaLabel: string;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className={cn(
            "shrink-0 text-muted-foreground hover:bg-muted hover:text-foreground",
            className,
          )}
          aria-label={ariaLabel}
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation();
            onClick();
          }}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left" sideOffset={6}>
        {ariaLabel}
      </TooltipContent>
    </Tooltip>
  );
}

export function CoachHistoryFullPageSessionRow({
  active,
  badgeLabel,
  deleteAriaLabel,
  deletePending,
  editAriaLabel,
  onDelete,
  onEdit,
  onOpen,
  onTogglePin,
  pinAriaLabel,
  replyPreview,
  readOnly = false,
  session,
  title,
  unpinAriaLabel,
}: {
  active: boolean;
  badgeLabel?: string;
  deleteAriaLabel: string;
  deletePending: boolean;
  editAriaLabel: string;
  onDelete: () => void;
  onEdit: () => void;
  onOpen: () => void;
  onTogglePin: () => void;
  pinAriaLabel: string;
  replyPreview: string;
  readOnly?: boolean;
  session: CoachSessionListItem;
  title: string;
  unpinAriaLabel: string;
}) {
  const isPinned = Boolean(session.pinnedAt);

  return (
    <div
      className={cn(
        "group/session-row relative h-full min-h-0 cursor-pointer overflow-hidden rounded-card",
        "bg-surface transition-colors duration-150",
        "hover:bg-muted",
        active && "bg-nav-active text-nav-active-foreground hover:bg-nav-active",
      )}
    >
      <div
        className={cn(
          "absolute right-2 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-px p-1",
          "opacity-100 transition-opacity duration-150",
          "sm:opacity-0 sm:transition-opacity",
          "sm:group-hover/session-row:opacity-100 sm:group-focus-within/session-row:opacity-100",
        )}
      >
        <HistoryRowIconButton
          ariaLabel={isPinned ? unpinAriaLabel : pinAriaLabel}
          disabled={readOnly}
          onClick={onTogglePin}
        >
          {isPinned ? (
            <HugeIcon icon={PinOffIcon} className="h-3.5 w-3.5" />
          ) : (
            <HugeIcon icon={PinIcon} className="h-3.5 w-3.5" />
          )}
        </HistoryRowIconButton>
        <HistoryRowIconButton
          ariaLabel={editAriaLabel}
          disabled={readOnly}
          onClick={onEdit}
        >
          <HugeIcon icon={PencilEdit02Icon} className="h-3.5 w-3.5" />
        </HistoryRowIconButton>
        <HistoryRowIconButton
          ariaLabel={deleteAriaLabel}
          className="text-destructive hover:bg-destructive/15 hover:text-destructive"
          disabled={readOnly || deletePending}
          onClick={onDelete}
        >
          <HugeIcon icon={Delete02Icon} className="h-3.5 w-3.5" />
        </HistoryRowIconButton>
      </div>

      <button
        type="button"
        className="flex h-full min-h-0 w-full cursor-pointer items-start rounded-[inherit] px-4 py-3 pr-12 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        onClick={onOpen}
      >
        <Item
          size="sm"
          variant="muted"
          className="min-h-0 min-w-0 flex-1 items-start bg-transparent px-0 py-0 hover:bg-transparent"
        >
          <ItemContent className="min-h-0 min-w-0 gap-1">
            <div className="flex min-w-0 items-center gap-2">
              {badgeLabel ? (
                <Badge variant="outline" className="shrink-0 text-muted-foreground">
                  {badgeLabel}
                </Badge>
              ) : null}
              <div className="min-w-0 truncate text-body font-medium leading-snug text-foreground">
                {title}
              </div>
            </div>
            <div className="line-clamp-2 text-caption leading-snug text-muted-foreground">
              {replyPreview}
            </div>
          </ItemContent>
        </Item>
      </button>
    </div>
  );
}
