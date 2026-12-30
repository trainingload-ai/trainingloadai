"use client";

import { RouteOffIcon } from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";

type MapWebGLUnavailableVariant = "mini" | "card" | "full";

export function MapWebGLUnavailable({
  variant = "card",
  className,
}: {
  variant?: MapWebGLUnavailableVariant;
  className?: string;
}) {
  const t = useTranslations("ActivityMap");

  if (variant === "mini") {
    return (
      <div
        role="status"
        data-testid="map-webgl-unavailable-mini"
        className={cn(
          "flex h-full w-full flex-col items-center justify-center gap-2 rounded-control bg-muted/40 px-4 py-3 text-center text-muted-foreground",
          className,
        )}
      >
        <HugeIcon
          icon={RouteOffIcon}
          aria-hidden="true"
          className="h-5 w-5 shrink-0 text-muted-foreground"
        />
        <div className="space-y-1">
          <p className="text-caption font-medium text-foreground">
            {t("webglUnavailableTitle")}
          </p>
          <p className="line-clamp-2 max-w-[240px] text-caption text-muted-foreground">
            {t("webglUnavailableDescription")}
          </p>
        </div>
      </div>
    );
  }

  if (variant === "full") {
    return (
      <div
        role="status"
        data-testid="map-webgl-unavailable-full"
        className={cn(
          "flex h-full w-full flex-1 items-center justify-center bg-muted/40 p-6",
          className,
        )}
      >
        <div className="flex max-w-md flex-col items-center gap-3 rounded-card bg-card p-6 text-center shadow-card">
          <HugeIcon
            icon={RouteOffIcon}
            aria-hidden="true"
            className="h-6 w-6 shrink-0 text-muted-foreground"
          />
          <div className="space-y-1">
            <h2 className="text-body font-medium text-foreground">
              {t("webglUnavailableTitle")}
            </h2>
            <p className="text-caption text-muted-foreground">
              {t("webglUnavailableDescription")}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      data-testid="map-webgl-unavailable-card"
      className={cn(
        "flex h-full w-full flex-col items-center justify-center gap-2 rounded-card bg-muted/40 px-6 py-4 text-center text-muted-foreground",
        className,
      )}
    >
      <HugeIcon
        icon={RouteOffIcon}
        aria-hidden="true"
        className="h-5 w-5 shrink-0 text-muted-foreground"
      />
      <div className="max-w-sm space-y-1">
        <p className="text-body font-medium text-foreground">
          {t("webglUnavailableTitle")}
        </p>
        <p className="text-caption text-muted-foreground">
          {t("webglUnavailableDescription")}
        </p>
      </div>
    </div>
  );
}
