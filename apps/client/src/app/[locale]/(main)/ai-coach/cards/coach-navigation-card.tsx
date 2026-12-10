"use client";

import { ArrowRight01Icon, ArrowUpRight01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

type CoachNavigationCardProps = {
  icon: HugeIconData;
  title: string;
  subtitle?: string;
} & ({ href: string; onOpen?: never } | { onOpen: () => void; href?: never });

export function CoachNavigationCard({
  icon,
  title,
  subtitle,
  href,
  onOpen,
}: CoachNavigationCardProps) {
  const endIcon = href ? ArrowUpRight01Icon : ArrowRight01Icon;
  const content = (
    <>
      <HugeIcon icon={icon} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate leading-4">{title}</span>
        {subtitle ? (
          <span className="mt-1 block truncate text-xs font-normal text-muted-foreground">
            {subtitle}
          </span>
        ) : null}
      </span>
      <HugeIcon icon={endIcon} aria-hidden />
    </>
  );
  const className =
    "min-h-14 w-full max-w-sm justify-start gap-3 rounded-card bg-surface px-4 py-3 text-start hover:bg-muted";

  return href ? (
    <Button asChild variant="ghost" size="auto" className={className}>
      <Link href={href}>{content}</Link>
    </Button>
  ) : (
    <Button
      type="button"
      variant="ghost"
      size="auto"
      className={className}
      onClick={onOpen}
    >
      {content}
    </Button>
  );
}
