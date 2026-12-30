import { planScheduleViewTool } from './planScheduleView.tool';
import * as shared from './plan-schedule-view.shared';
import type { AiToolContext } from '../tool.types';

describe('planScheduleViewTool', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const sampleSnapshot: shared.ProjectedScheduleSnapshot = {
    from: '2026-12-21',
    to: '2027-01-03',
    plan: {
      id: 'plan-default-1',
      title: 'Training Plan',
      status: 'ACTIVE',
      periodWeeks: 1,
      startDate: '2026-12-24',
    },
    draft: null,
    workouts: [],
    dayMarkers: [],
    competitions: [],
  };

  it('strips default plan container metadata when called during TODAY_SUGGESTION background task', async () => {
    jest
      .spyOn(shared, 'loadProjectedSchedule')
      .mockResolvedValue(sampleSnapshot);

    const ctx = {
      session: { user: { id: 'user-1' } },
      currentTurnCalendar: { date: '2026-12-24', timezone: 'Asia/Shanghai' },
      backgroundTask: { taskType: 'TODAY_SUGGESTION' },
    } as unknown as AiToolContext;

    const result = await planScheduleViewTool.execute(ctx, {});
    expect(result.plan).toBeNull();
    const summarized = planScheduleViewTool.summarizeForModel!({
      maxChars: 16000,
      ctx,
      input: {},
      output: result,
    }) as { plan: unknown };
    expect(summarized.plan).toBeNull();
    expect(JSON.stringify(summarized)).not.toContain('Training Plan');
  });

  it('preserves plan metadata for interactive chat', async () => {
    jest
      .spyOn(shared, 'loadProjectedSchedule')
      .mockResolvedValue(sampleSnapshot);

    const ctx = {
      session: { user: { id: 'user-1' } },
      currentTurnCalendar: { date: '2026-12-24', timezone: 'Asia/Shanghai' },
    } as unknown as AiToolContext;

    const result = await planScheduleViewTool.execute(ctx, {});
    expect(result.plan).toEqual(sampleSnapshot.plan);
  });
});
