import { advancePmc, projectionModel, shiftPmcDay } from './pmc-projection';
type Entry = { itemId: string; date: string; load: number | null };
export type AlternativeRequest = {
  asOf: string;
  horizon: number;
  proposedSessions?: { date: string; load?: number; itemId?: string }[];
};
type State = { ctl: number; atl: number };

function scenario(baseline: State | null, entries: Entry[]) {
  let state = baseline;
  return (date: string) => {
    const sessions = entries.filter((e) => e.date === date);
    const load = sessions.some(
      (e) => e.load == null || !Number.isFinite(e.load) || e.load < 0,
    )
      ? null
      : sessions.reduce((n, e) => n + e.load!, 0);
    state =
      load !== null && state ? advancePmc(state.ctl, state.atl, load) : null;
    return {
      load,
      count: sessions.length,
      ctl: state?.ctl ?? null,
      atl: state?.atl ?? null,
      tsb: state ? state.ctl - state.atl : null,
    };
  };
}

export function projectLoadAlternatives(
  baseline: State | null,
  original: Entry[],
  options: AlternativeRequest,
) {
  const edits = options.proposedSessions ?? [];
  const proposal = original.map((s) => ({ ...s }));
  const end = shiftPmcDay(options.asOf, options.horizon);
  const changed = new Set<string>();
  for (const [i, edit] of edits.entries()) {
    if (edit.date <= options.asOf || edit.date > end) return null;
    if (edit.itemId) {
      const existing = proposal.find((e) => e.itemId === edit.itemId);
      if (!existing || changed.has(edit.itemId)) return null;
      changed.add(edit.itemId);
      existing.date = edit.date;
      existing.load = edit.load ?? existing.load;
    } else if (edit.load != null)
      proposal.push({
        date: edit.date,
        load: edit.load,
        itemId: 'candidate:' + i,
      });
    else return null;
  }
  const scheduled = scenario(baseline, original),
    proposed = scenario(baseline, proposal);
  const items = Array.from({ length: options.horizon }, (_, i) => {
    const date = shiftPmcDay(options.asOf, i + 1);
    return { date, scheduled: scheduled(date), proposed: proposed(date) };
  });
  return {
    baseline,
    model: projectionModel,
    items,
    assumptions: [
      'STORED_PMC_AS_OF',
      'SCHEDULED_SESSIONS_COMPLETED',
      'UNSCHEDULED_DAYS_AS_REST',
      'NO_UNPLANNED_LOAD',
      'UNKNOWN_LOAD_STOPS_STATE',
      'SCENARIO_NOT_MEASUREMENT',
    ],
    limitations: [
      ...(!baseline ? ['NO_VALID_BASELINE'] : []),
      ...(items.some((i) => i.scheduled.load == null || i.proposed.load == null)
        ? ['PLAN_LOAD_MISSING']
        : []),
    ],
  };
}
