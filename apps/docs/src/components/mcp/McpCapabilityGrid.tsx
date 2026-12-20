import type { McpPromptCardId, McpToolName } from "@/lib/mcp-landing";
import { McpTelemetry, type McpTelemetryLabels } from "./McpTelemetry";
import styles from "./mcp-landing.module.css";

const categories = [
  {
    id: "weeklyFatigue",
    tools: ["review_training", "get_training_day", "project_training_load"],
  },
  {
    id: "blockComparison",
    tools: ["find_activities", "inspect_activity", "analyze_intervals"],
  },
  {
    id: "planAdherence",
    tools: ["read_calendar", "preview_workouts", "apply_calendar_change"],
  },
  {
    id: "healthReadiness",
    tools: [
      "get_athlete_profile",
      "get_health_summary",
      "get_connection_status",
    ],
  },
] satisfies { id: McpPromptCardId; tools: McpToolName[] }[];

export function McpCapabilityGrid({
  lang,
  labels,
  groups,
}: {
  lang: string;
  labels: McpTelemetryLabels;
  groups: readonly [string, string][];
}) {
  return (
    <div className="mt-12 grid gap-6 md:grid-cols-2">
      {categories.map(({ id, tools }, index) => {
        const [title, detail] = groups[index];
        return (
          <article className={styles.bentoSurface} key={id}>
            <McpTelemetry id={id} lang={lang} labels={labels} capability />
            <h3
              className={`${styles.cardTitle} mt-5 border-t border-divider pt-[18px]`}
            >
              {title}
            </h3>
            <p className={styles.cardText}>{detail}</p>
            <p className={styles.tools} translate="no">
              {tools.join(" · ")}
            </p>
          </article>
        );
      })}
    </div>
  );
}
