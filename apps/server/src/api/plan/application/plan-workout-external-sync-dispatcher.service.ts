import { Inject, Injectable, Optional } from '@nestjs/common';

export const PLAN_WORKOUT_EXTERNAL_SYNC_PROVIDERS = [
  'garmin',
  'wahoo',
  'intervals_icu',
  'suunto',
  'coros',
] as const;

export type PlanWorkoutExternalSyncProvider =
  (typeof PLAN_WORKOUT_EXTERNAL_SYNC_PROVIDERS)[number];

export type PlanWorkoutExternalSyncWindowEligibility =
  | 'ELIGIBLE'
  | 'PAST_DATE'
  | 'OUT_OF_WINDOW'
  | 'NOT_PLANNED';

export type PlanWorkoutExternalSyncItemStatus =
  | 'SYNCED'
  | 'DEGRADED'
  | 'NOT_SYNCED'
  | 'PENDING'
  | 'FAILED'
  | 'CONFLICT'
  | 'UNSUPPORTED'
  | 'OUT_OF_WINDOW'
  | 'PAST_DATE';

export type PlanWorkoutExternalSyncDeliveryQuality =
  | 'LOSSLESS'
  | 'DEGRADED'
  | null;

export type PlanWorkoutExternalSyncItem = {
  provider: PlanWorkoutExternalSyncProvider;
  status: PlanWorkoutExternalSyncItemStatus;
  canSync: boolean;
  deliveryQuality: PlanWorkoutExternalSyncDeliveryQuality;
  lastSyncedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
};

export type PlanWorkoutExternalSyncStatusResponse = {
  workoutId: string;
  scheduledDate: string | null;
  timezone: string;
  localToday: string;
  windowEndExclusive: string;
  windowEligibility: PlanWorkoutExternalSyncWindowEligibility;
  providers: PlanWorkoutExternalSyncItem[];
};

export type PlanWorkoutExternalSyncTriggerResponse =
  PlanWorkoutExternalSyncStatusResponse & {
    provider: PlanWorkoutExternalSyncProvider;
    item: PlanWorkoutExternalSyncItem | null;
  };

export type PlanWorkoutSyncTargetContext = {
  id: string;
  sportType: string;
  sportDefinitionCode: string | null;
  status: string;
  scheduledDate: string | null;
};

export type PlanWorkoutSupportAssessment = {
  supported: boolean;
  errorCode?: string;
  errorMessage?: string | null;
};

export type PlanWorkoutAdapterLiveOverlay = {
  status: 'PENDING' | 'FAILED' | 'CONFLICT';
  errorCode?: string | null;
  errorMessage?: string | null;
};

export interface PlanWorkoutExternalSyncAdapter {
  readonly provider: PlanWorkoutExternalSyncProvider;
  /** Optional pre-flight check before a mapping row exists (e.g., unsupported sport). */
  assessWorkoutSupport?(args: {
    userId: string;
    workout: PlanWorkoutSyncTargetContext;
  }): Promise<PlanWorkoutSupportAssessment> | PlanWorkoutSupportAssessment;
  /** Optional live delivery overlay (e.g., queued or failed async delivery tasks). */
  inspectPendingOrFailure?(args: {
    userId: string;
    connectionId: string;
    workoutId: string;
    lastSyncedAt: Date | null;
  }): Promise<PlanWorkoutAdapterLiveOverlay | null>;
  /** Synchronizes one verified 7-day eligible PLANNED workout immediately. */
  syncSingleWorkout(args: {
    userId: string;
    workoutId: string;
    timezone: string;
    localToday: string;
  }): Promise<unknown>;
}

export const PLAN_WORKOUT_EXTERNAL_SYNC_ADAPTERS = Symbol(
  'PLAN_WORKOUT_EXTERNAL_SYNC_ADAPTERS',
);

export function isPlanWorkoutExternalSyncProvider(
  value: string,
): value is PlanWorkoutExternalSyncProvider {
  return (PLAN_WORKOUT_EXTERNAL_SYNC_PROVIDERS as readonly string[]).includes(
    value,
  );
}

/**
 * Pluggable registry for single-workout external provider sync adapters.
 * Public Core registers Intervals.icu; Managed Server registers Garmin, Wahoo,
 * Suunto, and COROS without introducing any Public -> Managed imports.
 */
@Injectable()
export class PlanWorkoutExternalSyncDispatcher {
  private readonly adapters = new Map<
    PlanWorkoutExternalSyncProvider,
    PlanWorkoutExternalSyncAdapter
  >();

  constructor(
    @Optional()
    @Inject(PLAN_WORKOUT_EXTERNAL_SYNC_ADAPTERS)
    initialAdapters?: PlanWorkoutExternalSyncAdapter[],
  ) {
    if (Array.isArray(initialAdapters)) {
      for (const adapter of initialAdapters) {
        this.registerAdapter(adapter);
      }
    }
  }

  registerAdapter(adapter: PlanWorkoutExternalSyncAdapter): void {
    this.adapters.set(adapter.provider, adapter);
  }

  getAdapter(
    provider: PlanWorkoutExternalSyncProvider,
  ): PlanWorkoutExternalSyncAdapter | undefined {
    return this.adapters.get(provider);
  }

  hasAdapter(provider: PlanWorkoutExternalSyncProvider): boolean {
    return this.adapters.has(provider);
  }

  listRegisteredProviders(): PlanWorkoutExternalSyncProvider[] {
    return PLAN_WORKOUT_EXTERNAL_SYNC_PROVIDERS.filter((provider) =>
      this.adapters.has(provider),
    );
  }
}
