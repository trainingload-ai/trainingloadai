"use client";

import {
  Delete02Icon,
  FlashIcon,
  PencilEdit02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export type PendingSendItem = { id: string; text: string };

type CoachPendingSendQueueProps = {
  items: PendingSendItem[];
  locked: boolean;
  editingId: string | null;
  onEdit: (id: string) => void;
  onInterruptSend: (id: string) => void;
  onDelete: (id: string) => void;
};

export function CoachPendingSendQueue({
  items,
  locked,
  editingId,
  onEdit,
  onInterruptSend,
  onDelete,
}: CoachPendingSendQueueProps) {
  const t = useTranslations("AiCoachPage.queue");

  if (items.length === 0) {
    return null;
  }

  return (
    <div
      className={cn(
        "max-h-[min(30vh,200px)] overflow-y-auto rounded-card bg-surface px-2 py-2",
        locked && "opacity-90",
      )}
      role="list"
      aria-label={t("ariaList")}
    >
      <div className="mb-1 px-1 text-mobile-unit pc:text-caption font-medium uppercase tracking-normal text-muted-foreground">
        {t("title")}
      </div>
      <ul className="space-y-1">
        {items.map((item) => (
          <li
            key={item.id}
            className={cn(
              "grid grid-cols-[1fr_auto] items-start gap-x-2 gap-y-0 rounded-control px-2 py-2 text-sm",
              editingId === item.id && "bg-card shadow-card",
            )}
          >
            <p
              className="min-w-0 break-words text-body leading-snug text-foreground line-clamp-2"
              title={item.text}
            >
              {item.text}
            </p>
            <div className="flex shrink-0 items-center gap-px self-start pt-px">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground hover:text-foreground [&_svg]:size-3.5"
                disabled={locked && editingId !== item.id}
                onClick={() => onEdit(item.id)}
                aria-label={t("edit")}
              >
                <HugeIcon icon={PencilEdit02Icon} />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground hover:text-warning [&_svg]:size-3.5"
                disabled={locked}
                onClick={() => onInterruptSend(item.id)}
                aria-label={t("interruptSend")}
              >
                <HugeIcon icon={FlashIcon} />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground hover:text-destructive [&_svg]:size-3.5"
                disabled={locked}
                onClick={() => onDelete(item.id)}
                aria-label={t("delete")}
              >
                <HugeIcon icon={Delete02Icon} />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
