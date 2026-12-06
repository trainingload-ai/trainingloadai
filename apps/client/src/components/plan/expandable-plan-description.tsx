"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { usePcViewport } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { PlanDescriptionRich } from "./plan-description-rich";

export function ExpandablePlanDescription({
  description,
}: {
  description: string;
}) {
  const t = useTranslations();
  const id = useId();
  const isPc = usePcViewport();
  const content = useRef<HTMLDivElement>(null);
  const [canExpand, setCanExpand] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const element = content.current;
    if (!isPc || !element || expanded) return;
    const measure = () => setCanExpand(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [description, expanded, isPc]);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div ref={content} id={id} className={expanded ? undefined : "line-clamp-3"}>
        <PlanDescriptionRich markdown={description} variant="detail" />
      </div>
      {!isPc || canExpand || expanded ? <Button
        size="auto"
        variant="link"
        className="w-fit py-1"
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        {t(expanded ? "AiCoachPage.decision.showLess" : "AIAnalysis.expand")}
      </Button> : null}
    </div>
  );
}
