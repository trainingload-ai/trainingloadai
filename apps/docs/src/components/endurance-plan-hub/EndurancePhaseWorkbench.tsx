"use client";

import { useState } from "react";
import { ChevronDown, RotateCcw } from "lucide-react";
import type { PhaseTimelineCopy } from "./phase-coach-notes";
import {
  buildPhaseTracks,
  type HubUiMicroCopy,
  type RaceDistanceSplit,
} from "./sport-profile";
import styles from "./endurance-plan-hub.module.css";

export function EndurancePhaseWorkbench({
  previewRows,
  weeksSummary,
  levelSummary,
  volumeSummary,
  raceSplits,
  metricAnchors,
  timelineMode,
  ui,
  timelineCopy,
}: {
  previewRows: ReadonlyArray<readonly [string, string, string]>;
  weeksSummary: string;
  levelSummary: string;
  volumeSummary: string;
  raceSplits: readonly RaceDistanceSplit[];
  metricAnchors: readonly string[];
  timelineMode: "sequential" | "overlapping";
  ui: HubUiMicroCopy;
  timelineCopy: PhaseTimelineCopy;
}) {
  // Default to focusing Phase 0 so a concrete coach adjustment example is visible
  // immediately, while every other phase stays at full readable contrast.
  const [selectedIndex, setSelectedIndex] = useState<number | null>(0);
  const [showAll, setShowAll] = useState(false);

  const { tracks, hasOverlaps, totalWeeks } = buildPhaseTracks(previewRows);
  if (tracks.length === 0) return null;

  const useOverlap = timelineMode === "overlapping" || hasOverlaps;
  const isModified = showAll || selectedIndex !== 0;

  const togglePhase = (index: number) => {
    if (showAll) {
      setShowAll(false);
      setSelectedIndex(index);
      return;
    }
    setSelectedIndex((prev) => (prev === index ? null : index));
  };

  const toggleAll = () => {
    setShowAll((prev) => {
      const next = !prev;
      if (!next && selectedIndex === null) {
        setSelectedIndex(0);
      }
      return next;
    });
  };

  const resetTimeline = () => {
    setShowAll(false);
    setSelectedIndex(0);
  };

  const midWeek = Math.max(2, Math.round(totalWeeks / 2));

  return (
    <div
      className={styles.timelineShell}
      data-phase-workbench="true"
      data-timeline-mode={useOverlap ? "overlapping" : "sequential"}
      data-show-all={showAll ? "true" : "false"}
    >
      {/* One single compact inline summary line — no stacked boxes */}
      <div className={styles.timelineSummaryStrip}>
        <div className={styles.timelineFactsInline}>
          <span>{weeksSummary}</span>
          <span aria-hidden="true" className={styles.timelineFactSep}>·</span>
          <span>{levelSummary}</span>
          <span aria-hidden="true" className={styles.timelineFactSep}>·</span>
          <span>{volumeSummary}</span>
          {raceSplits.length > 0 ? (
            <>
              <span aria-hidden="true" className={styles.timelineFactSep}>·</span>
              <span className={styles.timelineSplitsInline}>
                {raceSplits
                  .map((s) => `${ui.disciplines[s.discipline]} ${s.value}`)
                  .join(" / ")}
              </span>
            </>
          ) : null}
        </div>

        <div className={styles.timelineAnchorsInline}>
          {metricAnchors.map((anchor) => (
            <span key={anchor} className={styles.timelineAnchorTag}>
              {anchor}
            </span>
          ))}
        </div>
      </div>

      {/* Compact control bar: hint + expand all / reset */}
      <div className={styles.timelineControlBar}>
        <p className={styles.timelineHint}>
          {useOverlap
            ? timelineCopy.hintOverlapping
            : timelineCopy.hintSequential}
        </p>

        <div className={styles.timelineActions}>
          <button
            type="button"
            className={styles.timelineActionBtn}
            aria-pressed={showAll}
            data-timeline-expand-all="true"
            onClick={toggleAll}
          >
            {showAll
              ? timelineCopy.collapseAllLabel
              : timelineCopy.expandAllLabel}
          </button>
          {isModified ? (
            <button
              type="button"
              className={styles.timelineActionBtn}
              data-timeline-reset="true"
              onClick={resetTimeline}
            >
              <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{timelineCopy.resetLabel}</span>
            </button>
          ) : null}
        </div>
      </div>

      {useOverlap ? (
        <div className={styles.timelineOverlapWrap}>
          <div className={styles.timelineWeekScale} aria-hidden="true">
            <span>W1</span>
            <span>W{midWeek}</span>
            <span>W{totalWeeks}</span>
          </div>

          <ol className={styles.timelineOverlapList}>
            {tracks.map((track) => {
              const isOpen = showAll || selectedIndex === track.index;
              const note = timelineCopy.notes[track.index];
              return (
                <li
                  key={`${track.weeksLabel}-${track.title}`}
                  className={styles.timelineOverlapItem}
                  data-phase-node={track.index}
                  data-active={isOpen ? "true" : undefined}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    className={styles.timelineOverlapTrigger}
                    onClick={() => togglePhase(track.index)}
                  >
                    <div className={styles.timelineOverlapTop}>
                      <div className={styles.timelineNodeMeta}>
                        <span className={styles.timelineWeekTag}>
                          {track.weeksLabel}
                        </span>
                        <span className={styles.timelinePhaseTitle}>
                          {track.title}
                        </span>
                      </div>
                      <ChevronDown
                        className={styles.timelineChevron}
                        aria-hidden="true"
                      />
                    </div>

                    <div className={styles.timelineOverlapTrack} aria-hidden="true">
                      <span
                        className={styles.timelineOverlapBar}
                        style={{
                          insetInlineStart: `${track.leftPct}%`,
                          inlineSize: `${track.widthPct}%`,
                        }}
                      />
                    </div>

                    <p className={styles.timelinePhaseDesc}>
                      {track.description}
                    </p>
                  </button>

                  {isOpen && note ? (
                    <div
                      className={styles.timelineCoachNote}
                      data-phase-coach-note={track.index}
                    >
                      <p className={styles.timelineCoachKicker}>
                        {timelineCopy.coachNoteLabel} · {note.trigger}
                      </p>
                      <p className={styles.timelineCoachBody}>
                        {note.suggestion}
                      </p>
                      <p className={styles.timelineCoachConfirm}>
                        {timelineCopy.confirmCue}
                      </p>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
        <ol className={styles.timelineSeqList}>
          {tracks.map((track) => {
            const isOpen = showAll || selectedIndex === track.index;
            const note = timelineCopy.notes[track.index];
            return (
              <li
                key={`${track.weeksLabel}-${track.title}`}
                className={styles.timelineSeqItem}
                data-phase-node={track.index}
                data-active={isOpen ? "true" : undefined}
              >
                <span aria-hidden="true" className={styles.timelineSeqDot} />

                <button
                  type="button"
                  aria-expanded={isOpen}
                  className={styles.timelineSeqTrigger}
                  onClick={() => togglePhase(track.index)}
                >
                  <div className={styles.timelineSeqHead}>
                    <span className={styles.timelineWeekTag}>
                      {track.weeksLabel}
                    </span>
                    <ChevronDown
                      className={styles.timelineChevron}
                      aria-hidden="true"
                    />
                  </div>
                  <h3 className={styles.timelinePhaseTitle}>{track.title}</h3>
                  <p className={styles.timelinePhaseDesc}>
                    {track.description}
                  </p>
                </button>

                {isOpen && note ? (
                  <div
                    className={styles.timelineCoachNote}
                    data-phase-coach-note={track.index}
                  >
                    <p className={styles.timelineCoachKicker}>
                      {timelineCopy.coachNoteLabel} · {note.trigger}
                    </p>
                    <p className={styles.timelineCoachBody}>{note.suggestion}</p>
                    <p className={styles.timelineCoachConfirm}>
                      {timelineCopy.confirmCue}
                    </p>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
