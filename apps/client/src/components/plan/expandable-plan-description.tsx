"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { PlanDescriptionRich } from "./plan-description-rich";

export function ExpandablePlanDescription({
  description,
}: {
  description: string;
}) {
  const t = useTranslations();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div id={id} className={expanded ? undefined : "line-clamp-3"}>
        <PlanDescriptionRich markdown={description} variant="detail" />
      </div>
      <Button
        size="auto"
        variant="link"
        className="w-fit py-1"
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        {t(expanded ? "AiCoachPage.decision.showLess" : "AIAnalysis.expand")}
      </Button>
    </div>
  );
}
