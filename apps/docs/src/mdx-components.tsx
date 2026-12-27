import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { DocsCodeBlock } from "@/components/DocsCodeBlock";
import { DocsTable } from "@/components/DocsTable";
import { Mermaid } from "@/components/Mermaid";
import * as TabsComponents from "fumadocs-ui/components/tabs";
import { ZoomableImage } from "@/components/ZoomableImage";
import { DocsDiagram } from "@/components/DocsDiagram";
import { DocsScreenshot } from "@/components/DocsScreenshot";
import { DocsTaskCard, DocsTaskGrid } from "@/components/DocsTaskGrid";

import { PDCChart } from "@/components/charts/PDCChartLazy";
import { StepsToMilesWidget } from "@/components/calculators/StepsToMilesWidget";
import { TenThousandStepsTables } from "@/components/calculators/TenThousandStepsTables";
import { StepsPerMileWidget } from "@/components/calculators/StepsPerMileWidget";
import { StepsInAMileTables } from "@/components/calculators/StepsInAMileTables";
import { PreRunFuelingWidget } from "@/components/calculators/PreRunFuelingWidget";
import { PreRunFuelingTables } from "@/components/calculators/PreRunFuelingTables";
import {
  AcRatioStatPreviewCard,
  AtlStatPreviewCard,
  CtlStatPreviewCard,
  MonotonyStatPreviewCard,
  TsbStatPreviewCard,
} from "@/app/components/doc-previews/fitness-status/AtlStatPreviewCard";

// use this function to get MDX components, you will need it for rendering MDX
export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    ...TabsComponents,
    Mermaid,
    pre: DocsCodeBlock,
    table: DocsTable,
    DocsDiagram,
    DocsScreenshot,
    DocsTaskCard,
    DocsTaskGrid,
    img: (props) => (
      <ZoomableImage
        {...props}
        className="my-7 rounded-surface bg-card ring-1 ring-border"
      />
    ),
    PDCChart,
    StepsToMilesWidget,
    TenThousandStepsTables,
    StepsPerMileWidget,
    StepsInAMileTables,
    PreRunFuelingWidget,
    PreRunFuelingTables,
    AcRatioStatPreviewCard,
    AtlStatPreviewCard,
    CtlStatPreviewCard,
    MonotonyStatPreviewCard,
    TsbStatPreviewCard,
    ...components,
  };
}
