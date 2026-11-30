import { assessPlanQuality } from '@shared/plan-quality';
import { reviewGeneratedPlanQuality } from '../plan-generation-policy';
import type { AiToolContext } from '../tool.types';

it.each(['GUIDANCE', 'REQUIRED'] as const)('keeps athlete-fixed totals strict while reviewing estimates (%s)', durationPolicy => {
  const target = { weekIndex: 1, phase: 'BASE' as const, focus: 'Aerobic work', trainingDays: { min: 2, max: 2 }, durationMinutes: { min: 60, max: 60 }, durationPolicy };
  const raw = assessPlanQuality(1, [{ weekIndex: 1, dayIndex: 1, sportType: 'RUN', durationSeconds: 1800 }], undefined, {
    assessmentId: 'assessment', weekTargets: [target], phases: [{ name: 'Base', startWeek: 1, endWeek: 1, purpose: 'Aerobic work', durationMinutes: { min: 60, max: 60 } }],
  });
  const ctx = { planGenerationFirst: true, planSuitability: { latest: { weekTargets: [target] } } } as unknown as AiToolContext;
  const reviewed = reviewGeneratedPlanQuality(ctx, raw);
  expect(reviewed.issues.find(issue => issue.code === 'WEEK_TARGET_TRAINING_DAYS')?.severity).toBe('WARNING');
  expect(reviewed.issues.find(issue => issue.code === 'WEEK_TARGET_DURATION')?.severity).toBe(durationPolicy === 'REQUIRED' ? 'ERROR' : 'WARNING');
  expect(reviewed.issues.find(issue => issue.code === 'PHASE_TARGET_DURATION')?.severity).toBe('WARNING');
});
