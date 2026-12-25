import { ArrowRight } from "lucide-react";
import { TrackedLink } from "@/components/TrackedLink";
import { McpClientBrandGlyph } from "@/components/mcp/McpBrandIcons";
import { isLocaleAllowedForPath, withLocalePath } from "@/lib/locale-url";
import { MCP_DIAGRAM_SUBPAGE_HREFS } from "@/lib/mcp-client-pages";
import type { McpClientId } from "@/lib/mcp-landing";
import { CyclingMcpConversation } from "./CyclingMcpConversation";
import {
  CYCLING_MCP_WALL_ROWS,
  type CyclingMcpCopy,
} from "./cycling-mcp-data";
import type { PhaseTimelineCopy } from "./phase-coach-notes";
import { buildPhaseTracks } from "./sport-profile";
import styles from "./endurance-plan-hub.module.css";

function resolveMcpClientHref(lang: string, id: McpClientId): string {
  const subpage = MCP_DIAGRAM_SUBPAGE_HREFS[id];
  if (subpage && isLocaleAllowedForPath(lang, subpage)) {
    return withLocalePath(lang, subpage);
  }
  return `${withLocalePath(lang, "/features/mcp")}?client=${id}#connect-client`;
}

export function CyclingMcpAndPhases({
  lang,
  mcpCopy,
  mcpHref,
  phaseTitle,
  phaseSubtitle,
  previewRows,
  weeksSummary,
  levelSummary,
  volumeSummary,
  metricAnchors,
  timelineCopy,
}: {
  lang: string;
  mcpCopy: CyclingMcpCopy;
  mcpHref: string;
  phaseTitle: string;
  phaseSubtitle: string;
  previewRows: ReadonlyArray<readonly [string, string, string]>;
  weeksSummary: string;
  levelSummary: string;
  volumeSummary: string;
  metricAnchors: readonly string[];
  timelineCopy: PhaseTimelineCopy;
}) {
  const { tracks } = buildPhaseTracks(previewRows);

  return (
    <>
      {/* Section 3A: Frameless MCP Split — Left concise Q&A + CTA, Right 3/4/3 Brand Icon Wall */}
      <section aria-labelledby="mcp-coach-heading" className={styles.section}>
        <div className={styles.shell}>
          <div className={styles.mcpSplit} data-cycling-mcp-section="true">
            <div className={styles.mcpLeftCol}>
              <div className={styles.mcpHeader}>
                <span className={styles.mcpBadge}>
                  <span aria-hidden="true" className={styles.eyebrowDot} />
                  <span>{mcpCopy.badge}</span>
                </span>
                <h2 id="mcp-coach-heading" className={styles.sectionTitle}>
                  {mcpCopy.title}
                </h2>
                <p className={styles.sectionLead}>{mcpCopy.subtitle}</p>
              </div>

              <CyclingMcpConversation copy={mcpCopy} />

              <div className={styles.mcpFooter}>
                <TrackedLink
                  href={mcpHref}
                  eventName="plan_related_click"
                  eventProperties={{
                    slug: "cycling-training-plan",
                    target: mcpHref,
                    cta_location: "cycling_mcp_spotlight",
                    locale: lang,
                  }}
                  className={styles.primaryButton}
                >
                  <span>{mcpCopy.connectCta}</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </TrackedLink>
              </div>
            </div>

            {/* Right column: Frameless 3 / 4 / 3 staggered centered brand icon wall */}
            <div
              className={styles.mcpIconWall}
              role="navigation"
              aria-label={mcpCopy.wallAriaLabel}
              data-mcp-client-wall="true"
            >
              {CYCLING_MCP_WALL_ROWS.map((row, rowIdx) => (
                <ul
                  key={rowIdx}
                  role="list"
                  className={styles.mcpWallRow}
                  data-row-size={row.length}
                >
                  {row.map((client) => {
                    const href = resolveMcpClientHref(lang, client.id);
                    const ariaLabel = mcpCopy.wallLinkAriaPattern.replace(
                      "{name}",
                      client.name,
                    );
                    return (
                      <li key={client.id} className={styles.mcpIconWallItem}>
                        <TrackedLink
                          href={href}
                          aria-label={ariaLabel}
                          data-mcp-wall-client={client.id}
                          eventName="plan_related_click"
                          eventProperties={{
                            slug: "cycling-training-plan",
                            target: href,
                            cta_location: `cycling_mcp_wall_${client.id}`,
                            locale: lang,
                          }}
                          className={styles.mcpIconTile}
                        >
                          <span
                            className={styles.mcpIconBox}
                            data-brand={client.id}
                            aria-hidden="true"
                          >
                            <McpClientBrandGlyph
                              id={client.id}
                              className={
                                client.id === "workbuddy"
                                  ? styles.mcpIconGlyphRounded
                                  : styles.mcpIconGlyph
                              }
                            />
                          </span>
                          <span className={styles.mcpIconLabel}>
                            {client.name}
                          </span>
                        </TrackedLink>
                      </li>
                    );
                  })}
                </ul>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 3B: Always-expanded 4-phase cycling reference — no collapse, no buttons, no repetition */}
      <section
        id="phases"
        aria-labelledby="phases-heading"
        className={styles.section}
        data-cycling-phases-expanded="true"
      >
        <div className={styles.shell}>
          <div className={styles.sectionHeader}>
            <h2 id="phases-heading" className={styles.sectionTitle}>
              {phaseTitle}
            </h2>
            <p className={styles.sectionLead}>{phaseSubtitle}</p>
          </div>

          <div className={styles.timelineShell}>
            <div className={styles.timelineSummaryStrip}>
              <div className={styles.timelineFactsInline}>
                <span>{weeksSummary}</span>
                <span aria-hidden="true" className={styles.timelineFactSep}>
                  ·
                </span>
                <span>{levelSummary}</span>
                <span aria-hidden="true" className={styles.timelineFactSep}>
                  ·
                </span>
                <span>{volumeSummary}</span>
              </div>

              <div className={styles.timelineAnchorsInline}>
                {metricAnchors.map((anchor) => (
                  <span key={anchor} className={styles.timelineAnchorTag}>
                    {anchor}
                  </span>
                ))}
              </div>
            </div>

            <ol className={styles.cyclingPhasesList}>
              {tracks.map((track) => {
                const note = timelineCopy.notes[track.index];
                return (
                  <li
                    key={`${track.weeksLabel}-${track.title}`}
                    className={styles.cyclingPhaseItem}
                    data-cycling-phase-card={track.index}
                  >
                    <span
                      aria-hidden="true"
                      className={styles.cyclingPhaseDot}
                    />
                    <article className={styles.cyclingPhaseCard}>
                      <span className={styles.timelineWeekTag}>
                        {track.weeksLabel}
                      </span>
                      <h3 className={styles.timelinePhaseTitle}>
                        {track.title}
                      </h3>
                      <p className={styles.timelinePhaseDesc}>
                        {track.description}
                      </p>

                      {note ? (
                        <div
                          className={styles.cyclingPhaseNote}
                          data-phase-coach-note={track.index}
                        >
                          <p className={styles.timelineCoachKicker}>
                            {note.trigger}
                          </p>
                          <p className={styles.timelineCoachBody}>
                            {note.suggestion}
                          </p>
                        </div>
                      ) : null}
                    </article>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </section>
    </>
  );
}
