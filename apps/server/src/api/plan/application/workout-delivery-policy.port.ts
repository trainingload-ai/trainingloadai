export type WorkoutDeliveryAction = 'SEND' | 'WITHDRAW';

export type WorkoutDeliveryTrigger =
  | 'explicit'
  | 'near_term'
  | 'scheduled'
  | 'retry'
  | 'reconnect'
  | 'cleanup';

export type WorkoutDeliveryDecisionKind =
  | 'ALLOW_SEND'
  | 'ALLOW_WITHDRAW'
  | 'PRESERVE'
  | 'BLOCK';

export type WorkoutDeliveryPolicyMode = 'UNRESTRICTED' | 'LOCAL' | 'ONLY';

export type WorkoutDeliveryDecision = {
  decision: WorkoutDeliveryDecisionKind;
  reasons: string[];
  policyMode: WorkoutDeliveryPolicyMode;
  /** True when any existing remote mapping must neither be modified nor deleted. */
  preserveExistingMapping: boolean;
};

export type WorkoutDeliveryPolicyCheckInput = {
  userId: string;
  workoutId: string | null;
  lineageWorkoutIds?: readonly string[];
  workoutRevision?: number | null;
  provider: string;
  connectionId: string | null;
  externalAthleteId?: string | null;
  action: WorkoutDeliveryAction;
  trigger: WorkoutDeliveryTrigger;
  mappingOrigin?: string | null;
  /** True only when an outbound operation would replace an entire week rather than a single workout. */
  wholeWeekReplacement?: boolean;
};

export const WORKOUT_DELIVERY_POLICY = Symbol('WORKOUT_DELIVERY_POLICY');

export interface WorkoutDeliveryPolicyPort {
  evaluate(
    input: WorkoutDeliveryPolicyCheckInput,
  ): Promise<WorkoutDeliveryDecision>;
}

/** Default policy for Self-host or unrestricted historical workouts. */
export function unrestrictedDeliveryDecision(
  action: WorkoutDeliveryAction,
): WorkoutDeliveryDecision {
  return {
    decision: action === 'WITHDRAW' ? 'ALLOW_WITHDRAW' : 'ALLOW_SEND',
    reasons: [],
    policyMode: 'UNRESTRICTED',
    preserveExistingMapping: false,
  };
}
