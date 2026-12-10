import { useGuestAccessText } from "@deployment/managed-ui";
import {
  CheckmarkCircle02Icon,
  Delete02Icon,
  PauseCircleIcon,
  PlayCircleIcon,
  SentIcon,
  SquareIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import type { TrainingPlanDetail } from "@/api/plans";
import { Button } from "@/components/ui/button";
import {
  getLifecycleActions,
  getLifecycleDescription,
  type PlanLifecycleAction,
  type TranslateFn,
} from "@/components/plan/detail/plan-detail-utils";
import { Panel } from "@/components/plan/detail/plan-detail-panel";
import { cn } from "@/lib/utils";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

const actionIcons = {
  activate: PlayCircleIcon,
  resume: PlayCircleIcon,
  pause: PauseCircleIcon,
  complete: CheckmarkCircle02Icon,
  cancel: SquareIcon,
  delete: Delete02Icon,
} satisfies Record<PlanLifecycleAction, HugeIconData>;

const actionVariants = {
  brand: "brand",
  primary: "default",
  neutral: "ghost",
  destructive: "ghost",
} as const;

export function PlanDetailLifecyclePanel({
  plan,
  t,
  pendingAction,
  providerAction,
  onRequestAction,
}: {
  plan: TrainingPlanDetail;
  t: TranslateFn;
  pendingAction: PlanLifecycleAction | null;
  providerAction?: {
    providerName: string;
    connected: boolean;
    exporting: boolean;
    onExport: () => void;
  };
  onRequestAction: (action: PlanLifecycleAction) => void;
}) {
  const publicDemo = usePublicDemo();
  const demoText = useGuestAccessText();
  const busy = pendingAction !== null;
  const disabled = busy || publicDemo.active;
  const canExportToProvider =
    Boolean(providerAction) &&
    (plan.status === "ACTIVE" || plan.status === "PAUSED");
  const actions = getLifecycleActions(plan.status, plan.capabilities);
  const actionLabel = (action: PlanLifecycleAction) =>
    pendingAction === action
      ? t("lifecycle.pending")
      : t(`lifecycle.actions.${action}`);

  return (
    <Panel className="space-y-3">
      <div className="space-y-3 rounded-card bg-card p-4 shadow-card">
        <p className="text-caption leading-5 text-muted-foreground">
          {getLifecycleDescription(t, plan.status)}
        </p>
        {actions.length > 0 || canExportToProvider ? (
          <footer className="space-y-2">
            {canExportToProvider && providerAction ? (
              <Button
                size="touch-sm"
                variant="secondary"
                className="max-w-full whitespace-normal"
                disabled={
                  disabled ||
                  providerAction.exporting ||
                  !providerAction.connected
                }
                onClick={providerAction.onExport}
                title={
                  publicDemo.active
                    ? demoText("readOnlyAction")
                    : providerAction.connected
                      ? t("providerAction.exportPlan", {
                          provider: providerAction.providerName,
                        })
                      : t("providerAction.connectRequired", {
                          provider: providerAction.providerName,
                        })
                }
              >
                <HugeIcon icon={SentIcon} aria-hidden="true" />
                {providerAction.exporting
                  ? t("providerAction.exporting", {
                      provider: providerAction.providerName,
                    })
                  : t("providerAction.exportPlan", {
                      provider: providerAction.providerName,
                    })}
              </Button>
            ) : null}
            {actions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                {actions.map(({ action, tone }) => (
                  <Button
                    key={action}
                    size="touch-sm"
                    variant={actionVariants[tone]}
                    className={cn(
                      "max-w-full whitespace-normal",
                      tone === "neutral" && "bg-secondary text-secondary-foreground hover:bg-muted",
                      tone === "destructive" && "ms-auto text-destructive hover:bg-destructive-soft hover:text-destructive",
                    )}
                    disabled={disabled}
                    onClick={() => onRequestAction(action)}
                  >
                    <HugeIcon icon={actionIcons[action]} aria-hidden="true" />
                    {actionLabel(action)}
                  </Button>
                ))}
              </div>
            ) : null}
          </footer>
        ) : null}
      </div>
    </Panel>
  );
}
