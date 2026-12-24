export const ACTIVITY_READY_EVENT = 'activity.ready';

export class ActivityReadyEvent {
  constructor(
    public readonly userId: string,
    public readonly activityIds: readonly number[],
    public readonly latestActivityStartTime: Date | null = null,
  ) {}
}
