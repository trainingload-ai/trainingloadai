"use client";

import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  AlertCircleIcon,
  ArrowLeft02Icon,
  Home09Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useRouter } from "@/i18n/navigation";
import { useTranslations } from "next-intl";

const ActivityNotFound = () => {
  const router = useRouter();
  const t = useTranslations("ActivityNotFound");

  return (
    <div className="min-h-[60vh] flex items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-destructive-soft">
            <HugeIcon icon={AlertCircleIcon} className="h-8 w-8 text-destructive" />
          </div>
          <CardTitle className="text-xl font-semibold">{t("title")}</CardTitle>
        </CardHeader>
        <CardContent className="text-center space-y-4">
          <p className="text-muted-foreground">{t("description")}</p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center">
            <Button
              variant="outline"
              onClick={() => router.back()}
              className="flex items-center gap-2 tablet:hidden"
            >
              <HugeIcon icon={ArrowLeft02Icon} className="h-4 w-4" />
              {t("backButton")}
            </Button>
            <Button
              onClick={() => router.push("/activities")}
              className="flex items-center gap-2"
            >
              <HugeIcon icon={Home09Icon} className="h-4 w-4" />
              {t("homeButton")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default ActivityNotFound;
