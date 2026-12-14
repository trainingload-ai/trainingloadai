"use client";

import { type ComponentProps } from "react";
import { useTranslations } from "next-intl";
import { ScrollableRegion } from "@/components/ScrollableRegion";

export function DocsTable(props: ComponentProps<"table">) {
  const t = useTranslations("accessibility");
  return (
    <ScrollableRegion
      label={props["aria-label"] ?? t("dataTable")}
      role="group"
      data-docs-table="true"
      className="my-6 max-w-full overflow-x-auto prose-no-margin"
    >
      <table {...props} />
    </ScrollableRegion>
  );
}
