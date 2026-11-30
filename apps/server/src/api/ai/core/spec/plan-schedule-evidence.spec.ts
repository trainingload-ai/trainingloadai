import { readPlanScheduleEvidence } from '../plan-schedule-evidence';
import type { AiToolContext } from '../tool.types';

it('invalidates planning evidence when only a threshold or custom zone changes', async () => {
  let ftp = 200;
  let zoneMaximum = 150;
  const ctx = {
    session: { user: { id: 'athlete' } },
    userService: {
      getComposedUserProfile: async () => ({ ftp, tp: 3.3, lthr: 170 }),
    },
    coachTools: {
      zoneRangesProfile: async () => ({
        power: { zones: [{ min: 100, max: zoneMaximum }] },
      }),
    },
  } as unknown as AiToolContext;
  const readFacts = async () => ({
    revision: 'unchanged-health-training-memory',
  });
  const initial = await readPlanScheduleEvidence(ctx, readFacts, ['CYCLING']);
  expect(
    (await readPlanScheduleEvidence(ctx, readFacts, ['CYCLING'])).revision,
  ).toBe(initial.revision);
  ftp = 230;
  const newThreshold = await readPlanScheduleEvidence(ctx, readFacts, [
    'CYCLING',
  ]);
  expect(newThreshold.revision).not.toBe(initial.revision);
  zoneMaximum = 165;
  const newZone = await readPlanScheduleEvidence(ctx, readFacts, ['CYCLING']);
  expect(newZone.revision).not.toBe(newThreshold.revision);
  expect(newZone.facts.intensity[0].thresholds.ftp).toBe(230);
});
