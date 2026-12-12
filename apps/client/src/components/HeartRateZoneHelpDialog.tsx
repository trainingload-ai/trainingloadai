import React from "react";
import { useTranslations } from "next-intl";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogDescription,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
  AdaptiveDialogTrigger,
} from "@/components/ui/adaptive-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { HelpCircleIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { HeartRateZoneModel } from "@/api/settings";
import { settingsDialogDesktopClassName } from "@/components/ui/dialog-sizes";

interface HeartRateZoneHelpDialogProps {
  currentModel?: HeartRateZoneModel | string;
}

export function HeartRateZoneHelpDialog({
  currentModel,
}: HeartRateZoneHelpDialogProps) {
  const t = useTranslations("UserProfile.fields.heartRateZoneModel.help");

  const getRowClass = (model: HeartRateZoneModel) => {
    return currentModel === model
      ? "bg-brand text-brand-foreground hover:bg-brand [&>td]:text-brand-foreground"
      : "";
  };

  const currentModelLabel = (
    <span className="sr-only">{` (${t("current")})`}</span>
  );

  return (
    <AdaptiveDialog>
      <AdaptiveDialogTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
          aria-label={t("title")}
        >
          <HugeIcon icon={HelpCircleIcon} className="w-4 h-4" />
        </button>
      </AdaptiveDialogTrigger>
      <AdaptiveDialogContent desktopClassName={settingsDialogDesktopClassName}>
        <AdaptiveDialogHeader>
          <AdaptiveDialogTitle>{t("title")}</AdaptiveDialogTitle>
          <AdaptiveDialogDescription>
            {t("description")}
          </AdaptiveDialogDescription>
        </AdaptiveDialogHeader>
        <div className="space-y-4 p-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[180px]">
                  {t("table.model")}
                </TableHead>
                <TableHead>{t("table.basis")}</TableHead>
                <TableHead>{t("table.features")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className={getRowClass(HeartRateZoneModel.KARVONEN)}>
                <TableCell className="font-medium">
                  {t("models.karvonen.name")}
                  {currentModel === HeartRateZoneModel.KARVONEN
                    ? currentModelLabel
                    : null}
                </TableCell>
                <TableCell>{t("models.karvonen.basis")}</TableCell>
                <TableCell>{t("models.karvonen.features")}</TableCell>
              </TableRow>
              <TableRow className={getRowClass(HeartRateZoneModel.FRIEL)}>
                <TableCell className="font-medium">
                  {t("models.friel.name")}
                  {currentModel === HeartRateZoneModel.FRIEL
                    ? currentModelLabel
                    : null}
                </TableCell>
                <TableCell>{t("models.friel.basis")}</TableCell>
                <TableCell>{t("models.friel.features")}</TableCell>
              </TableRow>
              <TableRow className={getRowClass(HeartRateZoneModel.MHR)}>
                <TableCell className="font-medium">
                  {t("models.mhr.name")}
                  {currentModel === HeartRateZoneModel.MHR
                    ? currentModelLabel
                    : null}
                </TableCell>
                <TableCell>{t("models.mhr.basis")}</TableCell>
                <TableCell>{t("models.mhr.features")}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
          <div className="text-sm text-muted-foreground bg-muted/45 p-3 rounded-md">
            {t("fallback")}
          </div>
        </div>
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
}
