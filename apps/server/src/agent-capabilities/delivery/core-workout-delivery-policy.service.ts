import { Inject, Injectable, Optional } from '@nestjs/common';
import { ThirdPartyProvider, type Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { planWorkoutDelegate } from '@/api/plan/persistence/plan-db';
import { externalProviderConnectionDelegate } from '@/integrations/external-provider/persistence/external-provider-connection.repository';
import {
  unrestrictedDeliveryDecision,
  type WorkoutDeliveryAction,
  type WorkoutDeliveryDecision,
  type WorkoutDeliveryPolicyCheckInput,
} from '@/api/plan/application/workout-delivery-policy.port';
import {
  PLAN_SYNC_PROVIDERS,
  type PlanSyncProviderId,
} from '../plan-sync/plan-sync.contract';
import {
  DELIVERY_KILL_SWITCH_PORT,
  type DeliveryKillSwitchPort,
  type DeliveryPolicyTargetBinding,
  type McpWorkoutDeliveryPolicyPort,
  type UpsertWorkoutDeliveryPolicyInput,
} from '../ports/agent-capabilities-extensions.port';
import { isDeliveryProviderPaused as defaultIsProviderPaused } from './delivery-kill-switch';

function parseTargetBindings(raw: unknown): DeliveryPolicyTargetBinding[] {
  if (!Array.isArray(raw)) return [];
  const out: DeliveryPolicyTargetBinding[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.connectionId === 'string' &&
      typeof rec.provider === 'string' &&
      typeof rec.externalAthleteId === 'string' &&
      PLAN_SYNC_PROVIDERS.includes(rec.provider as PlanSyncProviderId)
    ) {
      out.push({
        connectionId: rec.connectionId,
        provider: rec.provider as PlanSyncProviderId,
        externalAthleteId: rec.externalAthleteId,
        authEpoch: typeof rec.authEpoch === 'string' ? rec.authEpoch : null,
      });
    }
  }
  return out;
}

function parseSuppressedTargets(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string' && v.length > 0);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Default Public Core delivery policy service backed by `WorkoutDeliveryPolicy`.
 * Enforces per-workout LOCAL / ONLY restrictions and Intervals.icu connection checks.
 * Managed Cloud overrides this port with `ManagedWorkoutDeliveryPolicyService`.
 */
@Injectable()
export class CoreWorkoutDeliveryPolicyService
  implements McpWorkoutDeliveryPolicyPort
{
  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(DELIVERY_KILL_SWITCH_PORT)
    private readonly killSwitch?: DeliveryKillSwitchPort,
  ) {}

  async setPolicy(
    input: UpsertWorkoutDeliveryPolicyInput,
    tx?: Prisma.TransactionClient,
  ) {
    const db = tx ?? this.prisma;
    const allowedTargets =
      input.mode === 'ONLY' ? (input.allowedTargets ?? []) : [];
    const allowedIds = new Set(allowedTargets.map((t) => t.connectionId));
    let explicitWithdrawTargets = input.explicitWithdrawTargets ?? [];
    let suppressedTargets = input.suppressedTargets ?? [];
    if (input.preservePriorWithdrawals) {
      const existing = await db.workoutDeliveryPolicy.findUnique({
        where: {
          userId_workoutId: {
            userId: input.userId,
            workoutId: input.workoutId,
          },
        },
      });
      if (existing) {
        const mergedWithdrawById = new Map<
          string,
          DeliveryPolicyTargetBinding
        >();
        for (const item of parseTargetBindings(
          existing.explicitWithdrawTargets,
        )) {
          if (!allowedIds.has(item.connectionId)) {
            mergedWithdrawById.set(item.connectionId, item);
          }
        }
        for (const item of explicitWithdrawTargets) {
          mergedWithdrawById.set(item.connectionId, item);
        }
        explicitWithdrawTargets = [...mergedWithdrawById.values()];
        suppressedTargets = Array.from(
          new Set([
            ...parseSuppressedTargets(existing.suppressedTargets).filter(
              (id) => !allowedIds.has(id),
            ),
            ...suppressedTargets,
          ]),
        );
      }
    }
    return db.workoutDeliveryPolicy.upsert({
      where: {
        userId_workoutId: {
          userId: input.userId,
          workoutId: input.workoutId,
        },
      },
      create: {
        userId: input.userId,
        workoutId: input.workoutId,
        workoutRevision: input.workoutRevision,
        mode: input.mode,
        allowedTargets: allowedTargets as unknown as Prisma.InputJsonValue,
        explicitWithdrawTargets:
          explicitWithdrawTargets as unknown as Prisma.InputJsonValue,
        suppressedTargets:
          suppressedTargets as unknown as Prisma.InputJsonValue,
        lossSummaryDigest: input.lossSummaryDigest ?? null,
      },
      update: {
        workoutRevision: input.workoutRevision,
        mode: input.mode,
        allowedTargets: allowedTargets as unknown as Prisma.InputJsonValue,
        explicitWithdrawTargets:
          explicitWithdrawTargets as unknown as Prisma.InputJsonValue,
        suppressedTargets:
          suppressedTargets as unknown as Prisma.InputJsonValue,
        lossSummaryDigest: input.lossSummaryDigest ?? null,
      },
    });
  }

  async authorizeExplicitSend(
    args: {
      userId: string;
      workoutId: string;
      workoutRevision: number;
      targets: DeliveryPolicyTargetBinding[];
      lossSummaryDigest?: string | null;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const db = tx ?? this.prisma;
    const existing = await db.workoutDeliveryPolicy.findUnique({
      where: {
        userId_workoutId: { userId: args.userId, workoutId: args.workoutId },
      },
    });
    const newById = new Map(args.targets.map((t) => [t.connectionId, t]));
    const mergedAllowed = [
      ...parseTargetBindings(existing?.allowedTargets).filter(
        (t) => !newById.has(t.connectionId),
      ),
      ...args.targets,
    ];
    const remainingWithdraw = parseTargetBindings(
      existing?.explicitWithdrawTargets,
    ).filter((t) => !newById.has(t.connectionId));
    const remainingSuppressed = parseSuppressedTargets(
      existing?.suppressedTargets,
    ).filter((id) => !newById.has(id));
    return this.setPolicy(
      {
        userId: args.userId,
        workoutId: args.workoutId,
        workoutRevision: args.workoutRevision,
        mode: 'ONLY',
        allowedTargets: mergedAllowed,
        explicitWithdrawTargets: remainingWithdraw,
        suppressedTargets: remainingSuppressed,
        lossSummaryDigest:
          args.lossSummaryDigest ?? existing?.lossSummaryDigest ?? null,
      },
      tx,
    );
  }

  async authorizeExplicitWithdrawal(
    args: {
      userId: string;
      workoutId: string;
      workoutRevision: number;
      targets: DeliveryPolicyTargetBinding[];
    },
    tx?: Prisma.TransactionClient,
  ) {
    const db = tx ?? this.prisma;
    const existing = await db.workoutDeliveryPolicy.findUnique({
      where: {
        userId_workoutId: { userId: args.userId, workoutId: args.workoutId },
      },
    });
    const withdrawById = new Map(args.targets.map((t) => [t.connectionId, t]));
    const remainingAllowed = parseTargetBindings(
      existing?.allowedTargets,
    ).filter((t) => !withdrawById.has(t.connectionId));
    const mergedWithdraw = [
      ...parseTargetBindings(existing?.explicitWithdrawTargets).filter(
        (t) => !withdrawById.has(t.connectionId),
      ),
      ...args.targets,
    ];
    const suppressed = parseSuppressedTargets(existing?.suppressedTargets);
    const mode: 'LOCAL' | 'ONLY' =
      existing?.mode === 'ONLY' && remainingAllowed.length > 0
        ? 'ONLY'
        : 'LOCAL';
    return this.setPolicy(
      {
        userId: args.userId,
        workoutId: args.workoutId,
        workoutRevision: args.workoutRevision,
        mode,
        allowedTargets: remainingAllowed,
        explicitWithdrawTargets: mergedWithdraw,
        suppressedTargets: suppressed,
        lossSummaryDigest: existing?.lossSummaryDigest ?? null,
      },
      tx,
    );
  }

  async recordExplicitWithdrawal(
    userId: string,
    workoutId: string,
    workoutRevision: number,
    connectionId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const db = tx ?? this.prisma;
    const existing = await db.workoutDeliveryPolicy.findUnique({
      where: { userId_workoutId: { userId, workoutId } },
    });
    const allowed = parseTargetBindings(existing?.allowedTargets).filter(
      (t) => t.connectionId !== connectionId,
    );
    const withdrawTargets = parseTargetBindings(
      existing?.explicitWithdrawTargets,
    ).filter((t) => t.connectionId !== connectionId);
    const suppressed = Array.from(
      new Set([
        ...parseSuppressedTargets(existing?.suppressedTargets),
        connectionId,
      ]),
    );
    const mode: 'LOCAL' | 'ONLY' =
      existing?.mode === 'ONLY' && allowed.length > 0 ? 'ONLY' : 'LOCAL';
    return this.setPolicy(
      {
        userId,
        workoutId,
        workoutRevision: existing?.workoutRevision ?? workoutRevision,
        mode,
        allowedTargets: allowed,
        explicitWithdrawTargets: withdrawTargets,
        suppressedTargets: suppressed,
        lossSummaryDigest: existing?.lossSummaryDigest ?? null,
      },
      tx,
    );
  }

  async clearPolicy(
    userId: string,
    workoutId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const db = tx ?? this.prisma;
    await db.workoutDeliveryPolicy.deleteMany({
      where: { userId, workoutId },
    });
  }

  async evaluate(
    input: WorkoutDeliveryPolicyCheckInput,
  ): Promise<WorkoutDeliveryDecision> {
    const paused =
      typeof this.killSwitch?.isDeliveryProviderPaused === 'function'
        ? this.killSwitch.isDeliveryProviderPaused(input.provider)
        : defaultIsProviderPaused(input.provider);
    if (paused) {
      return {
        decision: input.trigger === 'explicit' ? 'BLOCK' : 'PRESERVE',
        reasons: ['PROVIDER_PAUSED'],
        policyMode: 'UNRESTRICTED',
        preserveExistingMapping: true,
      };
    }

    if (input.action === 'WITHDRAW' && input.mappingOrigin === 'REMOTE') {
      return {
        decision: input.trigger === 'explicit' ? 'BLOCK' : 'PRESERVE',
        reasons: ['REMOTE_OWNED'],
        policyMode: 'UNRESTRICTED',
        preserveExistingMapping: true,
      };
    }

    const candidateIds = Array.from(
      new Set(
        [input.workoutId, ...(input.lineageWorkoutIds ?? [])].filter(
          (id): id is string => typeof id === 'string' && id.length > 0,
        ),
      ),
    );
    if (!candidateIds.length) {
      return unrestrictedDeliveryDecision(input.action);
    }

    const inputOrigin = (input as { workoutOrigin?: string | null })
      .workoutOrigin;
    let isThirdPartyOrigin = inputOrigin === 'THIRD_PARTY';
    let isExternalAiOrigin = inputOrigin === 'EXTERNAL_AI';
    const workoutDelegate = planWorkoutDelegate(this.prisma);
    if (
      !isThirdPartyOrigin &&
      !isExternalAiOrigin &&
      typeof workoutDelegate?.findMany === 'function'
    ) {
      const originRows = await workoutDelegate.findMany({
        where: { userId: input.userId, id: { in: candidateIds } },
        select: { id: true, origin: true },
      });
      isThirdPartyOrigin = originRows.some(
        (row) => row.origin === 'THIRD_PARTY',
      );
      isExternalAiOrigin = originRows.some(
        (row) => row.origin === 'EXTERNAL_AI',
      );
    }
    if (isThirdPartyOrigin) {
      return {
        decision: input.trigger === 'explicit' ? 'BLOCK' : 'PRESERVE',
        reasons: ['THIRD_PARTY_ORIGIN_READ_ONLY'],
        policyMode: 'UNRESTRICTED',
        preserveExistingMapping: true,
      };
    }

    const policies = await this.prisma.workoutDeliveryPolicy.findMany({
      where: {
        userId: input.userId,
        workoutId: { in: candidateIds },
      },
    });
    if (!policies.length) {
      if (isExternalAiOrigin) {
        return {
          decision: input.trigger === 'explicit' ? 'BLOCK' : 'PRESERVE',
          reasons: ['DELIVERY_LOCAL_ONLY'],
          policyMode: 'LOCAL',
          preserveExistingMapping: true,
        };
      }
      return unrestrictedDeliveryDecision(input.action);
    }

    const policy =
      policies.find((p) => p.workoutId === input.workoutId) ?? policies[0];
    const mode = policy.mode;
    const allowedTargets = parseTargetBindings(policy.allowedTargets);
    const withdrawTargets = parseTargetBindings(policy.explicitWithdrawTargets);
    const suppressedTargets = parseSuppressedTargets(policy.suppressedTargets);

    if (
      input.workoutRevision != null &&
      policy.workoutRevision !== input.workoutRevision
    ) {
      return {
        decision: input.trigger === 'explicit' ? 'BLOCK' : 'PRESERVE',
        reasons: ['STALE_REVISION'],
        policyMode: mode,
        preserveExistingMapping: true,
      };
    }

    const connectionId = input.connectionId;
    if (!connectionId) {
      return {
        decision: input.trigger === 'explicit' ? 'BLOCK' : 'PRESERVE',
        reasons: ['TARGET_NOT_FOUND'],
        policyMode: mode,
        preserveExistingMapping: true,
      };
    }

    if (input.action === 'WITHDRAW') {
      const bound = withdrawTargets.find(
        (t) => t.connectionId === connectionId && t.provider === input.provider,
      );
      if (input.trigger !== 'explicit' || !bound) {
        return {
          decision: input.trigger === 'explicit' ? 'BLOCK' : 'PRESERVE',
          reasons: ['WITHDRAW_NOT_AUTHORIZED'],
          policyMode: mode,
          preserveExistingMapping: true,
        };
      }
      const connReasons = await this.checkConnectionBinding(
        input.userId,
        connectionId,
        bound,
        input.action,
        input.externalAthleteId,
      );
      if (connReasons.length) {
        return {
          decision: 'BLOCK',
          reasons: connReasons,
          policyMode: mode,
          preserveExistingMapping: true,
        };
      }
      return {
        decision: 'ALLOW_WITHDRAW',
        reasons: [],
        policyMode: mode,
        preserveExistingMapping: false,
      };
    }

    if (mode === 'LOCAL' || suppressedTargets.includes(connectionId)) {
      return {
        decision: input.trigger === 'explicit' ? 'BLOCK' : 'PRESERVE',
        reasons:
          mode === 'LOCAL' ? ['DELIVERY_LOCAL_ONLY'] : ['TARGET_SUPPRESSED'],
        policyMode: mode,
        preserveExistingMapping: true,
      };
    }

    const bound = allowedTargets.find(
      (t) => t.connectionId === connectionId && t.provider === input.provider,
    );
    if (!bound) {
      return {
        decision: input.trigger === 'explicit' ? 'BLOCK' : 'PRESERVE',
        reasons: ['TARGET_NOT_ALLOWED'],
        policyMode: mode,
        preserveExistingMapping: true,
      };
    }

    const connReasons = await this.checkConnectionBinding(
      input.userId,
      connectionId,
      bound,
      input.action,
      input.externalAthleteId,
    );
    if (connReasons.length) {
      return {
        decision: input.trigger === 'explicit' ? 'BLOCK' : 'PRESERVE',
        reasons: connReasons,
        policyMode: mode,
        preserveExistingMapping: true,
      };
    }

    return {
      decision: 'ALLOW_SEND',
      reasons: [],
      policyMode: mode,
      preserveExistingMapping: false,
    };
  }

  private async checkConnectionBinding(
    userId: string,
    connectionId: string,
    bound: DeliveryPolicyTargetBinding,
    action: WorkoutDeliveryAction,
    expectedExternalAthleteId?: string | null,
  ): Promise<string[]> {
    const dbProviders = Object.values(ThirdPartyProvider) as string[];
    if (!dbProviders.includes(bound.provider)) {
      return ['PROVIDER_DISABLED'];
    }
    const connection = await externalProviderConnectionDelegate(
      this.prisma,
    ).findFirst({
      where: {
        id: connectionId,
        userId,
        provider: bound.provider as ThirdPartyProvider,
      },
      select: {
        id: true,
        status: true,
        externalAthleteId: true,
        metadata: true,
      },
    });
    if (!connection) return ['TARGET_NOT_FOUND'];
    const reasons: string[] = [];
    if (connection.status !== 'ACTIVE') reasons.push('CONNECTION_INACTIVE');
    if (!connection.externalAthleteId) {
      reasons.push('ACCOUNT_UNVERIFIED');
    } else if (
      connection.externalAthleteId !== bound.externalAthleteId ||
      (expectedExternalAthleteId &&
        connection.externalAthleteId !== expectedExternalAthleteId)
    ) {
      reasons.push('ACCOUNT_CHANGED');
    }
    const meta = asRecord(connection.metadata);
    const planSync = asRecord(meta.planSync);
    if (
      action !== 'WITHDRAW' &&
      bound.provider === 'intervals_icu' &&
      planSync.exportPlannedWorkouts !== true
    ) {
      reasons.push('EXPORT_DISABLED');
    }
    if (bound.authEpoch) {
      const currentEpoch =
        typeof meta.authEpoch === 'string' && meta.authEpoch.length > 0
          ? meta.authEpoch
          : null;
      if (currentEpoch && currentEpoch !== bound.authEpoch) {
        reasons.push('AUTHORIZATION_CHANGED');
      }
    }
    return reasons;
  }
}
