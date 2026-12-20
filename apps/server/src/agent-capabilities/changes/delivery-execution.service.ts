import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { WorkoutDeliveryIntent as IntentRow } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { workoutOriginReadOnlyReason } from '@/api/plan/application/plan-workout-mutability.policy';
import { evaluateDeliveryKillSwitch as defaultEvaluateKillSwitch } from '../delivery/delivery-kill-switch';
import {
  AGENT_OAUTH_ACCESS_LOCK,
  DELIVERY_KILL_SWITCH_PORT,
  MCP_WORKOUT_DELIVERY_POLICY,
  PLAN_SYNC_EXTRA_ADAPTERS,
  type AgentOAuthAccessLockPort,
  type DeliveryKillSwitchPort,
  type McpWorkoutDeliveryPolicyPort,
  type PlanSyncExtraAdaptersPort,
} from '../ports/agent-capabilities-extensions.port';
import { prismaPhysicalTable } from '../prisma-physical-table';
import type {
  PlanSyncProviderId,
  PlanSyncWorkoutInput,
} from '../plan-sync/plan-sync.contract';
import {
  PlanSyncPlatformRegistry,
  type PlanSyncExecutionOutcome,
  type PlanSyncReconcileOutcome,
  type PlanSyncWithdrawalOutcome,
} from '../plan-sync/plan-sync-platform.registry';
import { mapProviderRuntimeError } from '../plan-sync/plan-sync-error.mapper';
import {
  DEVICE_CONFIRMATION_NOTE,
  summarizeDeliveryStatuses,
  type DeliveryAction,
  type DeliveryReceiptItem,
  type DeliveryTargetStatus,
} from './delivery-change.contract';
import { lockProposalAccess } from './memory-change-access';

export const DELIVERY_PROVIDER_EXECUTOR = Symbol('DELIVERY_PROVIDER_EXECUTOR');

export type DeliveryProviderExecutor = {
  send(args: {
    userId: string;
    workoutId: string;
    workoutRevision: number;
    provider: PlanSyncProviderId;
    connectionId: string;
    operationKey: string;
    acceptDegraded: boolean;
    input: PlanSyncWorkoutInput;
  }): Promise<PlanSyncExecutionOutcome>;
  withdraw(args: {
    userId: string;
    workoutId: string;
    workoutRevision: number;
    provider: PlanSyncProviderId;
    connectionId: string;
    operationKey: string;
  }): Promise<PlanSyncWithdrawalOutcome>;
  reconcile(args: {
    userId: string;
    workoutId: string;
    workoutRevision: number;
    provider: PlanSyncProviderId;
    connectionId: string;
    action: 'SEND' | 'WITHDRAW';
    operationKey: string;
    providerDeliveryId?: string | null;
  }): Promise<PlanSyncReconcileOutcome>;
};

const CLAIM_LEASE_MS = 60_000;

const REAUTH_POLICY_REASONS = new Set([
  'ACCOUNT_CHANGED',
  'AUTHORIZATION_CHANGED',
  'CONNECTION_INACTIVE',
  'PROVIDER_PERMISSION_REQUIRED',
  'TARGET_NOT_FOUND',
  'ACCOUNT_UNVERIFIED',
  'EXPORT_DISABLED',
]);

function normalizeDbStatus(status: string): DeliveryTargetStatus {
  switch (status.toUpperCase()) {
    case 'QUEUED':
      return 'queued';
    case 'ACCEPTED':
      return 'accepted';
    case 'FAILED':
      return 'failed';
    case 'UNKNOWN':
      return 'unknown';
    case 'WITHDRAWN':
      return 'withdrawn';
    default:
      return 'pending';
  }
}

export function toDeliveryReceiptItem(row: IntentRow): DeliveryReceiptItem {
  const status = normalizeDbStatus(row.status);
  const needsReauth =
    row.errorCategory === 'reauth_required' ||
    row.errorCode === 'AUTHORIZATION_REVOKED' ||
    row.errorCode === 'PROVIDER_AUTHORIZATION_REQUIRED' ||
    row.errorCode === 'PROVIDER_NOT_CONNECTED' ||
    row.errorCode === 'PROVIDER_EXPORT_PERMISSION_REQUIRED';
  return {
    deliveryId: row.id,
    changeId: row.changeId,
    workoutId: `workout:${row.workoutId}`,
    workoutRevision: row.workoutRevision,
    connectionId: row.connectionId,
    provider: row.provider as PlanSyncProviderId,
    action: row.action.toLowerCase() === 'withdraw' ? 'withdraw' : 'send',
    status,
    externalId: row.externalId ?? null,
    providerDeliveryId: row.providerDeliveryId ?? null,
    errorCode: row.errorCode ?? null,
    errorCategory: row.errorCategory ?? null,
    errorMessage: row.errorMessage ?? null,
    retryable: status === 'failed' && row.retryable === true,
    retryAfterSeconds: row.retryAfterSeconds ?? null,
    needsReauth,
    // Independent device-level sync evidence is never inferred from platform API acceptance.
    deviceDeliveryConfirmed: false,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isUncertainTransportError(
  error: unknown,
  mapped: ReturnType<typeof mapProviderRuntimeError>,
): boolean {
  if (
    mapped.code === 'PROVIDER_DELIVERY_OUTCOME_UNCERTAIN' ||
    mapped.code === 'PROVIDER_TEMPORARILY_UNAVAILABLE'
  ) {
    return true;
  }
  const msg =
    error instanceof Error ? error.message.toUpperCase() : String(error).toUpperCase();
  return (
    msg.includes('TIMEOUT') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ECONNREFUSED') ||
    msg.includes('ABORTERROR') ||
    msg.includes('RESULT_UNKNOWN') ||
    msg.includes('NETWORK') ||
    msg.includes('SOCKET HANG UP') ||
    msg.includes('HTTP_502') ||
    msg.includes('HTTP_503') ||
    msg.includes('HTTP_504')
  );
}

@Injectable()
export class DeliveryExecutionService {
  private readonly logger = new Logger(DeliveryExecutionService.name);

  constructor(
    private readonly db: PrismaService,
    @Inject(MCP_WORKOUT_DELIVERY_POLICY)
    private readonly deliveryPolicy: McpWorkoutDeliveryPolicyPort,
    @Optional() private readonly registry?: PlanSyncPlatformRegistry,
    @Optional()
    @Inject(DELIVERY_PROVIDER_EXECUTOR)
    private readonly customExecutor?: DeliveryProviderExecutor,
    @Optional()
    @Inject(DELIVERY_KILL_SWITCH_PORT)
    private readonly killSwitch?: DeliveryKillSwitchPort,
    @Optional()
    @Inject(AGENT_OAUTH_ACCESS_LOCK)
    private readonly oauthAccessLock?: AgentOAuthAccessLockPort,
    @Optional()
    @Inject(PLAN_SYNC_EXTRA_ADAPTERS)
    private readonly extraAdapters?: PlanSyncExtraAdaptersPort,
  ) {}

  private resolveExecutor(): DeliveryProviderExecutor {
    if (this.customExecutor) return this.customExecutor;
    if (!this.registry) {
      throw new Error('DELIVERY_EXECUTOR_UNAVAILABLE');
    }
    const registry = this.registry;
    return {
      send: async ({
        userId,
        workoutId,
        provider,
        connectionId,
        operationKey,
        acceptDegraded,
        input,
      }) =>
        registry.get(provider).syncWorkout({
          userId,
          workoutId,
          workoutIndex: 0,
          input,
          acceptDegraded,
          connectionId,
          operationKey,
        }),
      withdraw: async ({
        userId,
        workoutId,
        provider,
        connectionId,
        operationKey,
      }) =>
        registry.get(provider).withdrawWorkout({
          userId,
          workoutId,
          connectionId,
          operationKey,
        }),
      reconcile: async ({
        userId,
        workoutId,
        provider,
        connectionId,
        action,
        providerDeliveryId,
      }) => {
        const adapter = registry.get(provider);
        if (adapter.reconcileWorkout) {
          return adapter.reconcileWorkout({
            userId,
            workoutId,
            action,
            connectionId,
            deliveryId: providerDeliveryId,
          });
        }
        const status = await adapter.getStatusByWorkout({ userId, workoutId });
        if (!status) {
          return {
            outcome: action === 'WITHDRAW' ? 'withdrawn' : 'unknown',
            externalId: null,
            providerDeliveryId: null,
            error: null,
          };
        }
        if (status.status === 'synced') {
          return {
            outcome: action === 'SEND' ? 'accepted' : 'unknown',
            externalId: status.externalId,
            providerDeliveryId: status.deliveryId,
            error: null,
          };
        }
        if (status.status === 'deleted') {
          return {
            outcome: action === 'WITHDRAW' ? 'withdrawn' : 'unknown',
            externalId: status.externalId,
            providerDeliveryId: status.deliveryId,
            error: null,
          };
        }
        if (status.status === 'queued' || status.status === 'sending') {
          return {
            outcome: 'queued',
            externalId: status.externalId,
            providerDeliveryId: status.deliveryId,
            error: null,
          };
        }
        return {
          outcome: 'unknown',
          externalId: status.externalId,
          providerDeliveryId: status.deliveryId,
          error: status.error,
        };
      },
    };
  }

  /**
   * Atomically claims one eligible intent row before any outbound call.
   * Ensures at most one dispatcher wins when explicit and background channels race,
   * while allowing safe reclaim after a worker crash once the lease expires.
   */
  async claimIntent(intentId: string): Promise<IntentRow | null> {
    const claimToken = randomUUID();
    const leaseUntil = new Date(Date.now() + CLAIM_LEASE_MS);
    const intentTable = prismaPhysicalTable(
      'WorkoutDeliveryIntent',
      't_workout_delivery_intent',
    );
    const claimed = await this.db.$queryRaw<Array<{ id: string }>>`
      UPDATE ${intentTable}
      SET claim_token = ${claimToken},
          claim_expires_at = ${leaseUntil},
          attempts = attempts + 1,
          updated_at = NOW()
      WHERE id = ${intentId}
        AND (
          (status = 'PENDING' AND (claim_token IS NULL OR claim_expires_at <= NOW()))
          OR (status = 'QUEUED' AND claim_expires_at IS NOT NULL AND claim_expires_at <= NOW())
        )
      RETURNING id
    `;
    if (!claimed.length) return null;
    return this.db.workoutDeliveryIntent.findUnique({
      where: { id: intentId },
    });
  }

  async dispatchChangeIntents(
    userId: string,
    changeId: string,
  ): Promise<DeliveryReceiptItem[]> {
    const rows = await this.db.workoutDeliveryIntent.findMany({
      where: { userId, changeId, status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
    });
    for (const row of rows) {
      await this.claimAndExecuteIntent(row.id);
    }
    return this.getIntentsForChange(userId, changeId);
  }

  /**
   * Selectively retries ONLY provably-unexecuted failed targets (`status=FAILED` & `retryable=true`).
   * Targets already in ACCEPTED, WITHDRAWN, QUEUED, or UNKNOWN are never re-dispatched.
   */
  async retryFailedForChange(
    userId: string,
    changeId: string,
  ): Promise<{ retriedIds: string[]; deliveries: DeliveryReceiptItem[] }> {
    const retryableRows = await this.db.workoutDeliveryIntent.findMany({
      where: {
        userId,
        changeId,
        status: 'FAILED',
        retryable: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    const retriedIds: string[] = [];
    for (const row of retryableRows) {
      const reset = await this.db.workoutDeliveryIntent.updateMany({
        where: {
          id: row.id,
          userId,
          status: 'FAILED',
          retryable: true,
        },
        data: {
          status: 'PENDING',
          claimToken: null,
          claimExpiresAt: null,
          errorCode: null,
          errorCategory: null,
          errorMessage: null,
          retryable: false,
          retryAfterSeconds: null,
        },
      });
      if (reset.count === 1) {
        retriedIds.push(row.id);
        await this.claimAndExecuteIntent(row.id);
      }
    }
    const deliveries = await this.getIntentsForChange(userId, changeId);
    return { retriedIds, deliveries };
  }

  async claimAndExecuteIntent(intentId: string): Promise<IntentRow | null> {
    const intent = await this.claimIntent(intentId);
    if (!intent) return null;

    // If reclaiming a previously QUEUED intent after lease expiry, probe status first
    // instead of blindly re-sending (read-only status reconciliation stays safe even when paused).
    if (intent.status === 'QUEUED') {
      return this.reconcileClaimedIntent(intent);
    }

    // 0. Pre-outbound operational kill-switch & per-provider pause gate.
    // Preserves confirmed PENDING intents for later reconciliation/resume with zero provider egress.
    const killSwitch =
      typeof this.killSwitch?.evaluateDeliveryKillSwitch === 'function'
        ? this.killSwitch.evaluateDeliveryKillSwitch(intent.provider)
        : defaultEvaluateKillSwitch(intent.provider);
    if (killSwitch.paused) {
      return this.markPaused(intent.id, {
        errorCode: killSwitch.code,
        errorMessage: killSwitch.message,
      });
    }

    // 1. Pre-outbound grant revocation check: revoked/reduced authorization stops unsent work immediately.
    if (
      intent.clientId &&
      intent.authMethod &&
      intent.credentialVersion &&
      intent.tokenId
    ) {
      const requiredScopes =
        intent.changeKind === 'delivery'
          ? ['plan:read', 'profile:read', 'delivery:propose']
          : ['plan:read', 'plan:propose', 'profile:read', 'delivery:propose'];
      const grantStillValid = await this.db.$transaction((tx) =>
        lockProposalAccess(
          tx,
          {
            userId: intent.userId,
            clientId: intent.clientId!,
            authMethod: intent.authMethod!,
            credentialVersion: intent.credentialVersion!,
            tokenId: intent.tokenId!,
          },
          requiredScopes,
          ['ATHLETE_MEMORY', 'AI_DATA_CONSENT'],
          this.oauthAccessLock,
        ),
      );
      if (!grantStillValid) {
        return this.markFailed(intent.id, {
          errorCode: 'AUTHORIZATION_REVOKED',
          errorCategory: 'reauth_required',
          errorMessage:
            'External AI authorization was revoked or reduced before dispatch; outbound delivery was stopped.',
          retryable: false,
        });
      }
    }

    // 2. Re-verify local workout exists at the confirmed revision.
    const workout = await this.db.planWorkout.findFirst({
      where: { id: intent.workoutId, userId: intent.userId },
      select: {
        id: true,
        name: true,
        sportType: true,
        sportDefinitionCode: true,
        scheduledDate: true,
        text: true,
        notes: true,
        poolLength: true,
        poolLengthUnit: true,
        revision: true,
        origin: true,
        status: true,
      },
    });
    if (!workout || workout.status !== 'PLANNED') {
      return this.markFailed(intent.id, {
        errorCode: 'WORKOUT_NOT_FOUND',
        errorCategory: 'rejected',
        errorMessage: 'Planned workout is no longer active in Trainingload.ai.',
        retryable: false,
      });
    }
    if (
      workoutOriginReadOnlyReason(workout.origin, 'EXTERNAL_AI', 'PRESCRIPTION')
    ) {
      return this.markFailed(intent.id, {
        errorCode: 'WORKOUT_READ_ONLY_ORIGIN',
        errorCategory: 'policy_blocked',
        errorMessage:
          'External AI can only deliver or withdraw workouts created by an external AI (origin=EXTERNAL_AI); outbound delivery was stopped.',
        retryable: false,
      });
    }
    if (workout.revision !== intent.workoutRevision) {
      return this.markFailed(intent.id, {
        errorCode: 'STALE_REVISION',
        errorCategory: 'conflict',
        errorMessage:
          'Workout revision changed after confirmation; outbound delivery was stopped.',
        retryable: false,
      });
    }

    // 3. Re-verify 10 per-workout delivery policy (account binding, auth epoch, region, permissions, conflicts).
    const actionUpper: 'SEND' | 'WITHDRAW' =
      intent.action.toUpperCase() === 'WITHDRAW' ? 'WITHDRAW' : 'SEND';
    const provider = intent.provider as PlanSyncProviderId;
    const policyDecision = await this.deliveryPolicy.evaluate({
      userId: intent.userId,
      workoutId: intent.workoutId,
      workoutRevision: intent.workoutRevision,
      provider,
      connectionId: intent.connectionId,
      externalAthleteId: intent.externalAthleteId ?? null,
      action: actionUpper,
      trigger: 'explicit',
    });
    const expectedDecision =
      actionUpper === 'WITHDRAW' ? 'ALLOW_WITHDRAW' : 'ALLOW_SEND';
    if (policyDecision.decision !== expectedDecision) {
      const primaryReason =
        policyDecision.reasons[0] ?? 'DELIVERY_POLICY_BLOCKED';
      const needsReauth = policyDecision.reasons.some((r) =>
        REAUTH_POLICY_REASONS.has(r),
      );
      return this.markFailed(intent.id, {
        errorCode: primaryReason,
        errorCategory: needsReauth ? 'reauth_required' : 'policy_blocked',
        errorMessage: `Delivery stopped by policy (${policyDecision.reasons.join(', ')}).`,
        retryable: false,
      });
    }

    // 4. Execute outbound provider call with deterministic operationKey & confirmed degradation acceptance.
    const executor = this.resolveExecutor();
    try {
      if (actionUpper === 'WITHDRAW') {
        const result = await executor.withdraw({
          userId: intent.userId,
          workoutId: intent.workoutId,
          workoutRevision: intent.workoutRevision,
          provider,
          connectionId: intent.connectionId,
          operationKey: intent.operationKey,
        });
        if (result.status === 'queued') {
          return this.db.workoutDeliveryIntent.update({
            where: { id: intent.id },
            data: {
              status: 'QUEUED',
              providerDeliveryId: result.deliveryId ?? null,
              claimExpiresAt: new Date(Date.now() + CLAIM_LEASE_MS),
              errorCode: null,
              errorCategory: null,
              errorMessage: null,
              retryable: false,
            },
          });
        }
        // Both 'deleted' and 'skipped' (remote 404 / already absent) converge idempotently to WITHDRAWN.
        // Record suppression so next-day rolling sync and listeners never resurrect this workout.
        await this.deliveryPolicy.recordExplicitWithdrawal(
          intent.userId,
          intent.workoutId,
          intent.workoutRevision,
          intent.connectionId,
        );
        return this.db.workoutDeliveryIntent.update({
          where: { id: intent.id },
          data: {
            status: 'WITHDRAWN',
            providerDeliveryId: result.deliveryId ?? null,
            claimToken: null,
            claimExpiresAt: null,
            errorCode: null,
            errorCategory: null,
            errorMessage: null,
            retryable: false,
            completedAt: new Date(),
          },
        });
      }

      const scheduledDate =
        workout.scheduledDate?.toISOString().slice(0, 10) ??
        new Date().toISOString().slice(0, 10);
      const syncInput: PlanSyncWorkoutInput = {
        clientWorkoutKey: `intent-${intent.id}`,
        workoutId: workout.id,
        scheduledDate,
        sportType: workout.sportType as PlanSyncWorkoutInput['sportType'],
        sportDefinitionCode: workout.sportDefinitionCode ?? undefined,
        name: workout.name ?? workout.sportType,
        workoutText: workout.text ?? 'work 30m',
        notes: workout.notes ?? undefined,
        options:
          workout.poolLength != null
            ? {
                poolLength: workout.poolLength,
                poolLengthUnit:
                  workout.poolLengthUnit === 'YARD' ? 'YARD' : 'METER',
              }
            : undefined,
      };

      const result = await executor.send({
        userId: intent.userId,
        workoutId: intent.workoutId,
        workoutRevision: intent.workoutRevision,
        provider,
        connectionId: intent.connectionId,
        operationKey: intent.operationKey,
        acceptDegraded: intent.acceptDegraded,
        input: syncInput,
      });

      if (result.status === 'queued') {
        return this.db.workoutDeliveryIntent.update({
          where: { id: intent.id },
          data: {
            status: 'QUEUED',
            providerDeliveryId: result.deliveryId ?? null,
            externalId: result.externalId ?? null,
            claimExpiresAt: new Date(Date.now() + CLAIM_LEASE_MS),
            errorCode: null,
            errorCategory: null,
            errorMessage: null,
            retryable: false,
          },
        });
      }

      return this.db.workoutDeliveryIntent.update({
        where: { id: intent.id },
        data: {
          status: 'ACCEPTED',
          providerDeliveryId: result.deliveryId ?? null,
          externalId: result.externalId ?? null,
          claimToken: null,
          claimExpiresAt: null,
          errorCode: null,
          errorCategory: null,
          errorMessage: null,
          retryable: false,
          completedAt: new Date(),
        },
      });
    } catch (error) {
      return this.handleExecutionError(intent, actionUpper, provider, error);
    }
  }

  private async handleExecutionError(
    intent: IntentRow,
    action: 'SEND' | 'WITHDRAW',
    provider: PlanSyncProviderId,
    error: unknown,
  ): Promise<IntentRow> {
    const extraMapper =
      typeof this.extraAdapters?.mapProviderError === 'function'
        ? this.extraAdapters.mapProviderError.bind(this.extraAdapters)
        : undefined;
    const mapped =
      typeof this.registry?.mapProviderError === 'function'
        ? this.registry.mapProviderError(provider, error, {
            workoutId: intent.workoutId,
          })
        : mapProviderRuntimeError(
            provider,
            error,
            { workoutId: intent.workoutId },
            extraMapper,
          );

    // Timeout / disconnect / 5xx: probe remote status first; if unverifiable, stay UNKNOWN (never guess!).
    if (isUncertainTransportError(error, mapped)) {
      return this.reconcileClaimedIntent(intent, mapped.message);
    }

    if (mapped.code === 'PROVIDER_RATE_LIMITED') {
      const retryAfterSeconds = mapped.retry_after_seconds ?? 60;
      return this.markFailed(intent.id, {
        errorCode: mapped.code,
        errorCategory: 'rate_limited',
        errorMessage: mapped.message,
        retryable: true,
        retryAfterSeconds,
      });
    }

    if (mapped.category === 'user_action_required') {
      return this.markFailed(intent.id, {
        errorCode: mapped.code,
        errorCategory: 'reauth_required',
        errorMessage: mapped.message,
        retryable: false,
      });
    }

    if (mapped.category === 'conflict') {
      return this.markFailed(intent.id, {
        errorCode: mapped.code,
        errorCategory: 'conflict',
        errorMessage: mapped.message,
        retryable: false,
      });
    }

    return this.markFailed(intent.id, {
      errorCode: mapped.code,
      errorCategory:
        mapped.category === 'agent_fixable' ? 'unsupported' : 'rejected',
      errorMessage: mapped.message,
      retryable: false,
    });
  }

  private async reconcileClaimedIntent(
    intent: IntentRow,
    fallbackMessage?: string,
  ): Promise<IntentRow> {
    const action: 'SEND' | 'WITHDRAW' =
      intent.action.toUpperCase() === 'WITHDRAW' ? 'WITHDRAW' : 'SEND';
    const provider = intent.provider as PlanSyncProviderId;
    const executor = this.resolveExecutor();
    const now = new Date();
    try {
      const probed = await executor.reconcile({
        userId: intent.userId,
        workoutId: intent.workoutId,
        workoutRevision: intent.workoutRevision,
        provider,
        connectionId: intent.connectionId,
        action,
        operationKey: intent.operationKey,
        providerDeliveryId: intent.providerDeliveryId,
      });
      if (probed.outcome === 'accepted' && action === 'SEND') {
        return this.db.workoutDeliveryIntent.update({
          where: { id: intent.id },
          data: {
            status: 'ACCEPTED',
            externalId: probed.externalId ?? intent.externalId,
            providerDeliveryId:
              probed.providerDeliveryId ?? intent.providerDeliveryId,
            claimToken: null,
            claimExpiresAt: null,
            errorCode: null,
            errorCategory: null,
            errorMessage: null,
            retryable: false,
            reconciledAt: now,
            completedAt: now,
          },
        });
      }
      if (probed.outcome === 'withdrawn' && action === 'WITHDRAW') {
        await this.deliveryPolicy.recordExplicitWithdrawal(
          intent.userId,
          intent.workoutId,
          intent.workoutRevision,
          intent.connectionId,
        );
        return this.db.workoutDeliveryIntent.update({
          where: { id: intent.id },
          data: {
            status: 'WITHDRAWN',
            externalId: probed.externalId ?? intent.externalId,
            providerDeliveryId:
              probed.providerDeliveryId ?? intent.providerDeliveryId,
            claimToken: null,
            claimExpiresAt: null,
            errorCode: null,
            errorCategory: null,
            errorMessage: null,
            retryable: false,
            reconciledAt: now,
            completedAt: now,
          },
        });
      }
      if (probed.outcome === 'queued') {
        return this.db.workoutDeliveryIntent.update({
          where: { id: intent.id },
          data: {
            status: 'QUEUED',
            externalId: probed.externalId ?? intent.externalId,
            providerDeliveryId:
              probed.providerDeliveryId ?? intent.providerDeliveryId,
            claimExpiresAt: new Date(Date.now() + CLAIM_LEASE_MS),
            reconciledAt: now,
          },
        });
      }
      if (probed.outcome === 'failed') {
        const err = probed.error;
        const retryable = err?.code === 'PROVIDER_RATE_LIMITED';
        return this.markFailed(intent.id, {
          errorCode: err?.code ?? 'PROVIDER_SYNC_FAILED',
          errorCategory:
            err?.category === 'user_action_required'
              ? 'reauth_required'
              : retryable
                ? 'rate_limited'
                : 'rejected',
          errorMessage: err?.message ?? fallbackMessage ?? 'Delivery failed.',
          retryable,
          retryAfterSeconds: err?.retry_after_seconds ?? null,
          reconciledAt: now,
        });
      }
    } catch (reconcileError) {
      this.logger.warn(
        `Reconcile probe failed for intent=${intent.id}: ${
          reconcileError instanceof Error
            ? reconcileError.message
            : String(reconcileError)
        }`,
      );
    }

    return this.db.workoutDeliveryIntent.update({
      where: { id: intent.id },
      data: {
        status: 'UNKNOWN',
        claimToken: null,
        claimExpiresAt: null,
        errorCode: 'OUTCOME_UNKNOWN',
        errorCategory: 'timeout_unknown',
        errorMessage:
          fallbackMessage ??
          'Platform response timed out and remote status could not be verified. Local workout is unchanged.',
        retryable: false,
        reconciledAt: now,
      },
    });
  }

  private markPaused(
    intentId: string,
    args: {
      errorCode: 'DELIVERY_PAUSED' | 'PROVIDER_PAUSED';
      errorMessage: string;
    },
  ) {
    return this.db.workoutDeliveryIntent.update({
      where: { id: intentId },
      data: {
        status: 'PENDING',
        claimToken: null,
        claimExpiresAt: null,
        errorCode: args.errorCode,
        errorCategory: 'paused',
        errorMessage: args.errorMessage,
        retryable: false,
        nextAttemptAt: null,
      },
    });
  }

  private markFailed(
    intentId: string,
    args: {
      errorCode: string;
      errorCategory: string;
      errorMessage: string;
      retryable: boolean;
      retryAfterSeconds?: number | null;
      reconciledAt?: Date | null;
    },
  ) {
    return this.db.workoutDeliveryIntent.update({
      where: { id: intentId },
      data: {
        status: 'FAILED',
        claimToken: null,
        claimExpiresAt: null,
        errorCode: args.errorCode,
        errorCategory: args.errorCategory,
        errorMessage: args.errorMessage,
        retryable: args.retryable,
        retryAfterSeconds: args.retryAfterSeconds ?? null,
        nextAttemptAt:
          args.retryable && args.retryAfterSeconds
            ? new Date(Date.now() + args.retryAfterSeconds * 1000)
            : null,
        ...(args.reconciledAt ? { reconciledAt: args.reconciledAt } : {}),
        completedAt: args.retryable ? null : new Date(),
      },
    });
  }

  async getIntentsForChange(
    userId: string,
    changeId: string,
  ): Promise<DeliveryReceiptItem[]> {
    const rows = await this.db.workoutDeliveryIntent.findMany({
      where: { userId, changeId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toDeliveryReceiptItem);
  }

  async reconcileAndGetStatus(
    userId: string,
    filter: {
      workoutIds?: string[];
      deliveryIds?: string[];
      provider?: PlanSyncProviderId;
    },
  ) {
    const rawWorkoutIds = filter.workoutIds?.map((id) =>
      id.startsWith('workout:') ? id.slice('workout:'.length) : id,
    );
    const where: Record<string, unknown> = { userId };
    if (filter.deliveryIds?.length) {
      where.id = { in: filter.deliveryIds };
    }
    if (rawWorkoutIds?.length) {
      where.workoutId = { in: rawWorkoutIds };
    }
    if (filter.provider) {
      where.provider = filter.provider;
    }

    const rows = await this.db.workoutDeliveryIntent.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: 50,
    });

    const updated: IntentRow[] = [];
    for (const row of rows) {
      if (row.status === 'QUEUED' || row.status === 'UNKNOWN') {
        if (this.customExecutor || this.registry) {
          updated.push(await this.reconcileClaimedIntent(row));
          continue;
        }
      }
      updated.push(row);
    }

    const items = updated.map(toDeliveryReceiptItem);
    return {
      items,
      summary: summarizeDeliveryStatuses(items),
      deviceConfirmationNote: DEVICE_CONFIRMATION_NOTE,
    };
  }
}
