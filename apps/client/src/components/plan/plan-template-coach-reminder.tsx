"use client";

import { AiChat02Icon, Alert02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";

import type {
  PlanTemplateEligibilityOption,
  PlanTemplateEligibilityStatus,
} from "@/api/plan-templates";
import { selectPlanTemplateCoachReminderReasons } from "@shared/plan-template-coach-reminder";

function blocksBuild(option?: PlanTemplateEligibilityOption) {
  return (
    option?.status === "INPUT_REQUIRED" || option?.status === "NOT_ELIGIBLE"
  );
}

export { blocksBuild as planTemplateBlocksBuild };

export function PlanTemplateCoachReminder({
  option,
  variant = "full",
}: {
  option?: PlanTemplateEligibilityOption;
  variant?: "full" | "compact";
}) {
  const locale = useLocale();
  const t = useTranslations("PlanTemplateCoachReminder");
  if (!option || option.status === "ELIGIBLE") return null;

  const statusKey: Record<PlanTemplateEligibilityStatus, string> = {
    ELIGIBLE: "ready",
    ELIGIBLE_WITH_WARNING: "baseWarning",
    ELIGIBLE_RPE_FALLBACK: "caution",
    INPUT_REQUIRED: "inputRequired",
    NOT_ELIGIBLE: "notReady",
  };
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const formatDuration = (value: number) => {
    const seconds = Math.max(0, Math.round(value));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return hours > 0
      ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
      : `${minutes}:${String(remainder).padStart(2, "0")}`;
  };
  const reasonText = (
    code: string,
    detail?: NonNullable<
      PlanTemplateEligibilityOption["reasonDetails"]
    >[number],
  ) => {
    if (code === "GOAL_NOT_SUPPORTED")
      return detail
        ? t("goalNotSupported", {
            actual: formatDuration(detail.actual),
            required: formatDuration(detail.required),
          })
        : t("goalNotSupportedGeneric");
    if (!detail) return t("genericRequirement");
    const actual =
      detail.unit === "meters" || detail.unit === "meters_per_week"
        ? number.format(detail.actual / 1000)
        : number.format(detail.actual);
    const required =
      detail.unit === "meters" || detail.unit === "meters_per_week"
        ? number.format(detail.required / 1000)
        : number.format(detail.required);
    if (code === "TEN_K_BASELINE_REQUIRED")
      return t("tenKBase", { actual, required });
    if (code === "HALF_MARATHON_BASELINE_REQUIRED")
      return t("halfMarathonBase", { actual, required });
    if (code === "MARATHON_LONG_RUN_REQUIRED")
      return t("marathonLongRun", { actual, required });
    if (code === "VO2_MAX_BELOW_SUPPORTED_RANGE")
      return t("vo2MaxBelowRange", { actual, required });
    if (code === "VO2_MAX_LOW_FOR_LONG_DISTANCE")
      return t("vo2MaxLowForDistance", { actual, required });
    if (code === "PLAN_PERIOD_TOO_SHORT")
      return t("planPeriod", { actual, required });
    return t("genericRequirement");
  };
  const messages = [
    ...new Set(
      selectPlanTemplateCoachReminderReasons(option).map((reason) => {
        if (reason.kind === "capabilityRequired") {
          return t("capabilityRequired");
        }
        if (reason.kind === "genericRequirement") {
          return t("genericRequirement");
        }
        return reasonText(reason.code, reason.detail);
      }),
    ),
  ];
  const blocked = blocksBuild(option);
  const caution = blocked || option.status === "ELIGIBLE_WITH_WARNING";
  const statusIcon = caution ? Alert02Icon : AiChat02Icon;

  if (variant === "compact") {
    return (
      <aside
        aria-label={t("label")}
        className={`rounded-control p-4 ${
          caution ? "bg-destructive-soft" : "bg-success-soft"
        }`}
      >
        <div className="flex items-start gap-3">
          <span
            className={`flex size-8 shrink-0 items-center justify-center rounded-control ${
              caution
                ? "bg-destructive text-destructive-foreground"
                : "bg-brand text-brand-foreground"
            }`}
          >
            <HugeIcon icon={statusIcon} aria-hidden="true" className="size-4" strokeWidth={2.5} />
          </span>
          <div className="min-w-0">
            <p className="text-body font-semibold leading-5 text-foreground">
              {t(statusKey[option.status])}
            </p>
            {messages[0] ? (
              <p className="mt-1 line-clamp-3 text-body font-medium leading-5 text-foreground/80">
                {messages[0]}
              </p>
            ) : null}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label={t("label")}
      className={`rounded-card p-4 ${
        caution ? "bg-destructive-soft" : "bg-success-soft"
      }`}
    >
      <div className="flex items-center gap-3">
        <span
          className={`flex size-10 shrink-0 items-center justify-center rounded-control ${
            caution
              ? "bg-destructive text-destructive-foreground"
              : "bg-brand text-brand-foreground"
          }`}
        >
          <HugeIcon icon={statusIcon} aria-hidden="true" className="size-5" strokeWidth={2.5} />
        </span>
        <div className="min-w-0">
          <p
            className={`text-caption font-semibold uppercase tracking-wider ${
              caution ? "text-destructive" : "text-success"
            }`}
          >
            {t("label")}
          </p>
          <p className="mt-1 text-subheading font-semibold leading-6 tracking-tight text-balance text-foreground">
            {t(statusKey[option.status])}
          </p>
        </div>
      </div>
      {messages.length > 0 ? (
        <ul className="mt-4 space-y-3">
          {messages.map((message, index) => (
            <li
              key={`${message}-${index}`}
              className="flex gap-3 text-body font-medium leading-6 text-foreground/90"
            >
              <span
                aria-hidden="true"
                className={`mt-2 size-2 shrink-0 rounded-full ${
                  caution ? "bg-destructive" : "bg-brand"
                }`}
              />
              <span>{message}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {blocked ? (
        <p className="mt-4 rounded-control bg-destructive px-4 py-3 text-body font-semibold leading-5 text-destructive-foreground">
          {t("buildBlocked")}
        </p>
      ) : null}
    </aside>
  );
}
