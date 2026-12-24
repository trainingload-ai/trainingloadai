import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { createHash, randomUUID } from 'node:crypto';
import {
  Prisma,
  type McpDeliveryChange as DeliveryChangeRow,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { PlanDeliveryReadService } from '@/api/plan/application/plan-delivery-read.service';
import { workoutOriginReadOnlyReason } from '@/api/plan/application/plan-workout-mutability.policy';
import { planWorkoutDelegate } from '@/api/plan/persistence/plan-db';
import {
  AGENT_OAUTH_ACCESS_LOCK,
  DELIVERY_KILL_SWITCH_PORT,
  MCP_WORKOUT_DELIVERY_POLICY,
  WORKOUT_CONVERSION_EXTRA_COMPILERS,
  type AgentOAuthAccessLockPort,
  type DeliveryKillSwitchPort,
  type McpWorkoutDeliveryPolicyPort,
  type WorkoutConversionExtraCompilersPort,
} from '../ports/agent-capabilities-extensions.port';
import { prismaPhysicalTable } from '../prisma-physical-table';
import { settingsMcpTokensUrl } from '../auth/mcp-access-token.constants';
import { CapabilityPolicyService } from '../capability-policy.service';
import {
  CapabilityError,
  CapabilityInputError,
  CapabilityNotFoundError,
  type AgentCapabilityExecutionContext as Context,
} from '../capability.types';
import type { PlanSyncProviderId } from '../plan-sync/plan-sync.contract';
import { PreviewConversion } from '../preview/conversion';
import { deliveryFacts } from '../preview/delivery-facts';
import {
  DEVICE_CONFIRMATION_NOTE,
  deliveryProposePayload,
  summarizeDeliveryStatuses,
  type DeliveryAction,
  type DeliveryChangeReceipt,
  type DeliveryProposeInput,
  type DeliveryProposePayload,
  type DeliveryReceiptItem,
} from './delivery-change.contract';
import { DeliveryExecutionService } from './delivery-execution.service';
import { lockProposalAccess } from './memory-change-access';

const hash = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('base64url');
const sha256Hex = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');

const DELIVERY_REQUIRED_SCOPES = [
  'plan:read',
  'profile:read',
  'delivery:propose',
] as const;

const staleError = () =>
  new CapabilityError(
    'STALE_PREVIEW',
    'The workout revisions or target platform connections changed. Refresh read_calendar/preview_workouts and retry.',
  );

function stripWorkoutPrefix(typedId: string): string {
  return typedId.startsWith('workout:')
    ? typedId.slice('workout:'.length)
    : typedId;
}

function subject(context: Context) {
  const { userId, clientId, authMethod, credentialVersion } = context;
  if (!clientId || !authMethod || !credentialVersion) {
    throw new CapabilityNotFoundError('Request unavailable.');
  }
  return { userId, clientId, authMethod, credentialVersion };
}

export type DeliveryReviewSummary = {
  action: DeliveryAction;
  workouts: Array<{
    workoutId: string;
    name: string | null;
    sportType: string;
    scheduledDate: string | null;
    revision: number;
    durationSeconds: number | null;
  }>;
  platforms: Array<{
    targetId: string;
    provider: PlanSyncProviderId;
    region: string;
    status: string;
    automatic: boolean;
    mapped: boolean;
    selected: boolean;
    impact: string;
    compatibility: string | null;
  }>;
  differences: Array<{
    workoutId: string;
    targetId: string;
    provider: PlanSyncProviderId;
    code: string;
    path: string;
    severity: 'ERROR' | 'WARNING';
    original: string | null;
    converted: string | null;
  }>;
  warnings: string[];
  preserveLocalNote: string | null;
};

type DeliveryReceiptMeta = {
  id: string;
  appliedAt: string;
  action: DeliveryAction;
};

function buildLiveReceipt(
  meta: DeliveryReceiptMeta | undefined,
  deliveries: DeliveryReceiptItem[],
): DeliveryChangeReceipt | undefined {
  if (!meta) return undefined;
  return {
    id: meta.id,
    appliedAt: meta.appliedAt,
    action: meta.action,
    deliveries,
    summary: summarizeDeliveryStatuses(deliveries),
    deviceConfirmationNote: DEVICE_CONFIRMATION_NOTE,
  };
}

function toolSummary(
  row: Omit<DeliveryChangeRow, 'payload'>,
  deliveries: DeliveryReceiptItem[] = [],
) {
  let status = row.status as
    | 'pending'
    | 'rejected'
    | 'expired'
    | 'stale'
    | 'applied';
  if (status === 'pending' && row.expiresAt <= new Date()) {
    status = 'expired';
  }
  const summaryObj = (row.summary ?? null) as DeliveryReviewSummary | null;
  const receiptMeta = (row.receipt ?? undefined) as
    | DeliveryReceiptMeta
    | undefined;
  const receipt = buildLiveReceipt(receiptMeta, deliveries);
  return {
    kind: 'delivery' as const,
    changeId: row.id,
    action: row.action as DeliveryAction,
    status,
    workoutCount: row.workoutCount,
    targetCount: row.targetCount,
    ...(status === 'pending'
      ? {
          reviewUrl: settingsMcpTokensUrl() + '?changeId=' + row.id,
          expiresAt: row.expiresAt.toISOString(),
        }
      : {}),
    warnings: summaryObj?.warnings ?? [],
    ...(receipt ? { receipt } : {}),
  };
}

function siteSummary(
  row: Omit<DeliveryChangeRow, 'payload'>,
  deliveries: DeliveryReceiptItem[] = [],
) {
  const base = toolSummary(row, deliveries);
  const summaryObj = (row.summary ?? null) as DeliveryReviewSummary | null;
  return {
    ...base,
    source: row.source,
    sourceName: row.sourceName,
    authMethod: row.authMethod,
    connection: row.clientId.slice(-6),
    createdAt: row.createdAt.toISOString(),
    summary: summaryObj,
  };
}

function throwForDeliveryBlockers(blockers: string[]): never {
  const suffix = blockers.length ? ` (${blockers.join(', ')})` : '';
  if (blockers.includes('INTEGRATION_DISABLED')) {
    throw new CapabilityError(
      'INTEGRATION_DISABLED',
      `One or more requested target integrations are disabled on this server.${suffix}`,
    );
  }
  if (blockers.includes('WORKOUT_READ_ONLY_ORIGIN')) {
    throw new CapabilityError(
      'WORKOUT_READ_ONLY_ORIGIN',
      `External AI can only send or withdraw workouts created by an external AI (origin=EXTERNAL_AI). Workouts created in Trainingload.ai or synced from third-party platforms are read-only.${suffix}`,
    );
  }
  if (blockers.includes('STALE_REVISION')) {
    throw staleError();
  }
  if (blockers.includes('AUTO_EXPORT_CONFLICT')) {
    throw new CapabilityError(
      'AUTO_EXPORT_CONFLICT',
      `An in-flight sync on another platform cannot be cancelled safely. Wait for it to finish and preview again.${suffix}`,
    );
  }
  if (blockers.includes('REMOTE_OWNED')) {
    throw new CapabilityInputError(
      `Cannot overwrite or withdraw a remote-owned coach workout.${suffix}`,
    );
  }
  throw new CapabilityInputError(
    `Delivery request cannot be applied: ${blockers.join(', ')}`,
  );
}

@Injectable()
export class DeliveryChangesService {
  constructor(
    private readonly policy: CapabilityPolicyService,
    private readonly db: PrismaService,
    private readonly config: ConfigService,
    private readonly snapshots: PlanDeliveryReadService,
    private readonly conversion: PreviewConversion,
    @Inject(MCP_WORKOUT_DELIVERY_POLICY)
    private readonly deliveryPolicy: McpWorkoutDeliveryPolicyPort,
    private readonly execution: DeliveryExecutionService,
    @Optional()
    @Inject(WORKOUT_CONVERSION_EXTRA_COMPILERS)
    private readonly extraCompilers?: WorkoutConversionExtraCompilersPort,
    @Optional()
    @Inject(DELIVERY_KILL_SWITCH_PORT)
    private readonly killSwitch?: DeliveryKillSwitchPort,
    @Optional()
    @Inject(AGENT_OAUTH_ACCESS_LOCK)
    private readonly oauthAccessLock?: AgentOAuthAccessLockPort,
  ) {}

  private async evaluatePayload(
    tx: Prisma.TransactionClient,
    userId: string,
    payload: DeliveryProposePayload,
  ) {
    const rawIds = payload.workoutIds.map(stripWorkoutPrefix);
    const workouts = await planWorkoutDelegate(tx).findMany({
      where: { userId, id: { in: rawIds } },
      select: {
        id: true,
        name: true,
        sportType: true,
        scheduledDate: true,
        revision: true,
        origin: true,
        plannedDurationSeconds: true,
        status: true,
      },
    });
    const workoutById = new Map(workouts.map((w) => [w.id, w]));

    const hardBlockers = new Set<string>();
    const warnings = new Set<string>();
    const summaryWorkouts: DeliveryReviewSummary['workouts'] = [];

    for (let i = 0; i < rawIds.length; i += 1) {
      const rawId = rawIds[i];
      const expectedRev = payload.revisions[i];
      const row = workoutById.get(rawId);
      if (!row || row.status !== 'PLANNED') {
        hardBlockers.add('WORKOUT_NOT_FOUND');
        continue;
      }
      if (workoutOriginReadOnlyReason(row.origin, 'EXTERNAL_AI', 'PRESCRIPTION')) {
        hardBlockers.add('WORKOUT_READ_ONLY_ORIGIN');
      }
      if (row.revision !== expectedRev) {
        hardBlockers.add('STALE_REVISION');
      }
      summaryWorkouts.push({
        workoutId: `workout:${row.id}`,
        name: row.name,
        sportType: row.sportType,
        scheduledDate: row.scheduledDate
          ? row.scheduledDate.toISOString().slice(0, 10)
          : null,
        revision: row.revision,
        durationSeconds: row.plannedDurationSeconds ?? null,
      });
    }

    const facts = await deliveryFacts(tx, userId, rawIds, this.config, {
      allowIntervalsSingleWorkout: true,
      extraCompilers: this.extraCompilers,
      killSwitch: this.killSwitch,
    });
    const targetById = new Map(
      facts.targetSnapshots.map((snap) => [snap.connectionId, snap]),
    );

    const selectedSnapshots: typeof facts.targetSnapshots = [];
    for (const targetId of payload.targets) {
      const snap = targetById.get(targetId);
      if (!snap) {
        hardBlockers.add('TARGET_NOT_FOUND');
      } else {
        selectedSnapshots.push(snap);
      }
    }

    const platformByTarget = new Map<
      string,
      DeliveryReviewSummary['platforms'][number]
    >();
    const differences: DeliveryReviewSummary['differences'] = [];

    for (const rawId of rawIds) {
      const row = workoutById.get(rawId);
      if (!row || row.status !== 'PLANNED') continue;
      if (workoutOriginReadOnlyReason(row.origin, 'EXTERNAL_AI', 'PRESCRIPTION')) {
        continue;
      }

      const evalFacts = facts.forEdit(rawId, {
        mode: 'only',
        targets: payload.targets,
      });
      for (const reason of evalFacts.reasons) {
        if (reason === 'ORPHANED_MAPPING') {
          warnings.add('ORPHANED_MAPPING');
        } else {
          hardBlockers.add(reason);
        }
      }

      for (const p of evalFacts.platforms) {
        const existing = platformByTarget.get(p.targetId);
        if (!existing) {
          platformByTarget.set(p.targetId, {
            targetId: p.targetId,
            provider: p.provider,
            region: p.region,
            status: p.status,
            automatic: p.automatic,
            mapped: p.mapped,
            selected: p.selected,
            impact: p.impact,
            compatibility: null,
          });
        } else {
          existing.mapped = existing.mapped || p.mapped;
          existing.selected = existing.selected || p.selected;
          if (p.impact === 'must_preserve') existing.impact = 'must_preserve';
          else if (p.impact === 'must_suppress' && existing.impact === 'none') {
            existing.impact = 'must_suppress';
          }
        }

        if (p.selected) {
          for (const code of p.blockers) {
            if (payload.action === 'withdraw') {
              // On withdraw, EXPORT_DISABLED or RETRY_PENDING shouldn't block explicit removal,
              // but disconnected, account changed, or remote-owned coach workouts must block.
              if (
                code === 'EXPORT_DISABLED' ||
                code === 'RETRY_PENDING' ||
                code === 'MAPPING_ACCOUNT_UNVERIFIED'
              ) {
                warnings.add(code);
              } else {
                hardBlockers.add(code);
              }
            } else {
              if (code === 'RETRY_PENDING' || code === 'REMOTE_CONFLICT') {
                warnings.add(code);
              } else {
                hardBlockers.add(code);
              }
            }
          }
          if (payload.action === 'withdraw' && !p.mapped) {
            warnings.add('ALREADY_ABSENT_ON_TARGET');
          }
        } else {
          if (p.blockers.includes('AUTO_EXPORT_CONFLICT')) {
            hardBlockers.add('AUTO_EXPORT_CONFLICT');
          }
          if (p.mapped) {
            warnings.add('EXISTING_REMOTE_WORKOUT_PRESERVED');
          }
        }
      }

      // For SEND, evaluate conversion compatibility and loss differences per selected target.
      if (payload.action === 'send' && selectedSnapshots.length > 0) {
        const snapshot = await this.snapshots.snapshot(userId, rawId, tx);
        if (!snapshot) {
          hardBlockers.add('WORKOUT_NOT_FOUND');
          continue;
        }
        for (const snap of selectedSnapshots) {
          const assessed = await this.conversion.assess(
            snap.provider,
            snapshot,
            facts.unitSystem,
          );
          const plat = platformByTarget.get(snap.connectionId);
          if (plat) {
            if (
              assessed.status === 'UNSUPPORTED' ||
              (assessed.status === 'DEGRADED' &&
                plat.compatibility !== 'UNSUPPORTED') ||
              plat.compatibility === null
            ) {
              plat.compatibility = assessed.status;
            }
          }
          if (assessed.status === 'UNSUPPORTED') {
            hardBlockers.add('UNSUPPORTED_WORKOUT');
          } else if (assessed.status === 'DEGRADED') {
            warnings.add('LOSS_REVIEW_REQUIRED');
          }
          for (const d of assessed.differences) {
            differences.push({
              workoutId: `workout:${rawId}`,
              targetId: snap.connectionId,
              provider: snap.provider,
              code: d.code,
              path: d.path,
              severity: d.severity,
              original: d.original,
              converted: d.converted,
            });
          }
        }
      }
    }

    const lossSummaryDigest = differences.length
      ? sha256Hex(differences)
      : null;

    const summary: DeliveryReviewSummary = {
      action: payload.action,
      workouts: summaryWorkouts,
      platforms: [...platformByTarget.values()],
      differences,
      warnings: [...warnings],
      preserveLocalNote:
        payload.action === 'withdraw'
          ? 'Withdrawal removes the workout only from the selected platform connections. Your local Trainingload.ai workout is preserved and automatic re-sync is suppressed for withdrawn targets.'
          : null,
    };

    return {
      rawIds,
      selectedSnapshots,
      facts,
      summary,
      differences,
      lossSummaryDigest,
      hardBlockers: [...hardBlockers],
    };
  }

  async apply(context: Context, input: DeliveryProposeInput) {
    const { requestKey, ...payload } = input;
    const owner = subject(context);
    if (!context.tokenId) throw staleError();
    const keyHash = hash(
      'apply_delivery',
      owner.authMethod,
      payload.action,
      requestKey,
    );
    const payloadHash = hash(payload);
    const identity = { ...owner, tokenId: context.tokenId };

    const txOutcome = await this.db.$transaction(
      async (tx) => {
        const access = await lockProposalAccess(
          tx,
          identity,
          [...DELIVERY_REQUIRED_SCOPES],
          ['UNIT_SYSTEM'],
          this.oauthAccessLock,
        );
        if (!access) throw staleError();

        const existing = await tx.mcpDeliveryChange.findFirst({
          where: { ...owner, keyHash },
        });
        if (existing) {
          if (existing.payloadHash !== payloadHash) {
            throw new CapabilityError(
              'KEY_CONFLICT',
              'This request key was already used for a different delivery request.',
            );
          }
          return {
            row: existing,
            changeId: existing.id,
            dispatchNow: false,
          };
        }

        const evaluated = await this.evaluatePayload(tx, owner.userId, payload);
        if (evaluated.hardBlockers.length > 0) {
          throwForDeliveryBlockers(evaluated.hardBlockers);
        }

        const id = randomUUID();
        const source = context.source ?? 'mcp';
        const decidedAt = new Date();
        const reviewHash = hash(
          id,
          identity,
          source,
          access.label,
          access.settings,
          decidedAt,
          payloadHash,
          evaluated.facts.binding,
          evaluated.summary,
        );

        const targetBindings = evaluated.selectedSnapshots.map((snap) => ({
          connectionId: snap.connectionId,
          provider: snap.provider,
          externalAthleteId: snap.externalAthleteId,
          authEpoch: snap.authEpoch,
        }));

        // 1. Update 10 per-workout delivery policy inside the same transaction.
        for (let i = 0; i < evaluated.rawIds.length; i += 1) {
          const rawWorkoutId = evaluated.rawIds[i];
          const workoutRevision = payload.revisions[i];
          if (payload.action === 'send') {
            await this.deliveryPolicy.authorizeExplicitSend(
              {
                userId: owner.userId,
                workoutId: rawWorkoutId,
                workoutRevision,
                targets: targetBindings,
                lossSummaryDigest: evaluated.lossSummaryDigest,
              },
              tx,
            );
          } else {
            await this.deliveryPolicy.authorizeExplicitWithdrawal(
              {
                userId: owner.userId,
                workoutId: rawWorkoutId,
                workoutRevision,
                targets: targetBindings,
              },
              tx,
            );
          }
        }

        const receiptId = randomUUID();
        const actionUpper = payload.action === 'withdraw' ? 'WITHDRAW' : 'SEND';

        // 2. Persist durable delivery intents with stable operation keys & confirmed losses.
        const intentRows = evaluated.rawIds.flatMap((rawWorkoutId, idx) => {
          const workoutRevision = payload.revisions[idx];
          return evaluated.selectedSnapshots.map((snap) => {
            const targetDiffs = evaluated.differences.filter(
              (d) =>
                d.workoutId === `workout:${rawWorkoutId}` &&
                d.targetId === snap.connectionId,
            );
            const targetLossDigest = targetDiffs.length
              ? sha256Hex(targetDiffs)
              : null;
            return {
              id: randomUUID(),
              userId: owner.userId,
              changeId: id,
              changeKind: 'delivery',
              receiptId,
              clientId: identity.clientId,
              authMethod: identity.authMethod,
              credentialVersion: identity.credentialVersion,
              tokenId: identity.tokenId,
              workoutId: rawWorkoutId,
              workoutRevision,
              connectionId: snap.connectionId,
              provider: snap.provider,
              externalAthleteId: snap.externalAthleteId ?? null,
              authEpoch: snap.authEpoch ?? null,
              action: actionUpper,
              operationKey: sha256Hex(
                owner.userId,
                rawWorkoutId,
                workoutRevision,
                snap.connectionId,
                actionUpper,
                id,
              ),
              lossSummaryDigest: targetLossDigest,
              acceptDegraded: targetDiffs.length > 0,
              confirmedLosses: targetDiffs.length
                ? (targetDiffs as unknown as Prisma.InputJsonValue)
                : Prisma.DbNull,
              status: 'PENDING',
            };
          });
        });

        if (intentRows.length > 0) {
          await tx.workoutDeliveryIntent.createMany({
            data: intentRows,
          });
        }

        // 3. Persist local write receipt & applied change row atomically.
        const receiptMeta: DeliveryReceiptMeta = {
          id: receiptId,
          appliedAt: decidedAt.toISOString(),
          action: payload.action,
        };
        const receiptKeyHash = sha256Hex(
          identity.clientId,
          identity.authMethod,
          identity.credentialVersion,
          'apply_delivery',
          keyHash,
        );
        await tx.mcpWriteReceipt.create({
          data: {
            userId: owner.userId,
            toolName: 'apply_delivery',
            keyHash: receiptKeyHash,
            payloadHash: sha256Hex(payloadHash),
            receipt: {
              changeId: id,
              ...receiptMeta,
            } as unknown as Prisma.InputJsonValue,
          },
        });

        const row = await tx.mcpDeliveryChange.create({
          data: {
            ...identity,
            id,
            source,
            sourceName: access.label,
            status: 'applied',
            decidedAt,
            keyHash,
            payloadHash,
            reviewHash,
            action: payload.action,
            workoutCount: payload.workoutIds.length,
            targetCount: payload.targets.length,
            payload: Prisma.DbNull,
            summary: evaluated.summary as unknown as Prisma.InputJsonValue,
            receiptId,
            receipt: receiptMeta as unknown as Prisma.InputJsonValue,
            expiresAt: decidedAt,
          },
        });

        return {
          row,
          changeId: id,
          dispatchNow: true,
        };
      },
      { isolationLevel: 'ReadCommitted' },
    );

    // Outbound platform requests run strictly AFTER the DB transaction commits!
    let deliveries: DeliveryReceiptItem[] = [];
    if (txOutcome.dispatchNow) {
      if (process.env.MCP_DELIVERY_AUTO_DISPATCH !== 'false') {
        deliveries = await this.execution.dispatchChangeIntents(
          owner.userId,
          txOutcome.changeId,
        );
      } else {
        deliveries = await this.execution.getIntentsForChange(
          owner.userId,
          txOutcome.changeId,
        );
      }
    } else if (txOutcome.row.status === 'applied') {
      deliveries = await this.execution.getIntentsForChange(
        owner.userId,
        txOutcome.changeId,
      );
    }

    return toolSummary(txOutcome.row, deliveries);
  }

  async propose(context: Context, input: DeliveryProposeInput) {
    const { requestKey, ...payload } = input;
    const owner = subject(context);
    if (!context.tokenId) throw staleError();
    const keyHash = hash(
      'propose_delivery',
      owner.authMethod,
      payload.action,
      requestKey,
    );
    const payloadHash = hash(payload);
    const identity = { ...owner, tokenId: context.tokenId };

    return this.db.$transaction(async (tx) => {
      const access = await lockProposalAccess(
        tx,
        identity,
        [...DELIVERY_REQUIRED_SCOPES],
        ['UNIT_SYSTEM'],
        this.oauthAccessLock,
      );
      if (!access) throw staleError();

      const existing = await tx.mcpDeliveryChange.findFirst({
        where: { ...owner, keyHash },
      });
      if (existing) {
        if (existing.payloadHash !== payloadHash) {
          throw new CapabilityError(
            'KEY_CONFLICT',
            'This request key was already used for a different delivery request.',
          );
        }
        return this.liveToolSummary(tx, existing);
      }

      const evaluated = await this.evaluatePayload(tx, owner.userId, payload);
      if (evaluated.hardBlockers.length > 0) {
        throwForDeliveryBlockers(evaluated.hardBlockers);
      }

      const id = randomUUID();
      const source = context.source ?? 'mcp';
      const expiresAt = new Date(
        Math.min(
          Date.now() + 15 * 60_000,
          access.expiresAt?.getTime() ?? Infinity,
        ),
      );
      const reviewHash = hash(
        id,
        identity,
        source,
        access.label,
        access.settings,
        expiresAt,
        payloadHash,
        evaluated.facts.binding,
        evaluated.summary,
      );

      const row = await tx.mcpDeliveryChange.create({
        data: {
          ...identity,
          id,
          source,
          sourceName: access.label,
          keyHash,
          payloadHash,
          reviewHash,
          action: payload.action,
          workoutCount: payload.workoutIds.length,
          targetCount: payload.targets.length,
          payload: payload as unknown as Prisma.InputJsonValue,
          summary: evaluated.summary as unknown as Prisma.InputJsonValue,
          expiresAt,
        },
      });
      return toolSummary(row, []);
    });
  }

  async status(context: Context, id: string) {
    // Enforce plan:read + profile:read without leaking existence to unauthorized callers.
    if (
      !context.scopes.includes('plan:read') ||
      !context.scopes.includes('profile:read')
    ) {
      return null;
    }
    const result = await this.db.$transaction(async (tx) => {
      const row = await tx.mcpDeliveryChange.findUnique({
        where: { id, ...subject(context) },
      });
      if (!row) return null;
      return this.liveToolSummary(tx, row);
    });
    if (!result) return null;
    if (result.status === 'applied') {
      const deliveries = await this.execution.getIntentsForChange(
        context.userId,
        id,
      );
      return {
        ...result,
        receipt: buildLiveReceipt(
          result.receipt
            ? {
                id: result.receipt.id,
                appliedAt: result.receipt.appliedAt,
                action: result.receipt.action,
              }
            : undefined,
          deliveries,
        ),
      };
    }
    return result;
  }

  async existsForUser(userId: string, id: string) {
    const row = await this.db.mcpDeliveryChange.findUnique({
      where: { id, userId },
      select: { id: true },
    });
    return !!row;
  }

  @Interval(60_000)
  async expire() {
    await this.db.mcpDeliveryChange.updateMany({
      where: { status: 'pending', expiresAt: { lte: new Date() } },
      data: {
        status: 'expired',
        payload: Prisma.DbNull,
        decidedAt: new Date(),
      },
    });
  }

  async list(userId: string) {
    const changes = this.db.mcpDeliveryChange;
    const recent = {
      orderBy: { createdAt: 'desc' },
      omit: { payload: true },
    } as const;
    const [pending, history] = await this.db.$transaction(
      [
        changes.findMany({ ...recent, where: { userId, status: 'pending' } }),
        changes.findMany({
          ...recent,
          where: { userId, status: { not: 'pending' } },
          take: 50,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    const items = pending.map((row) => {
      const item = siteSummary(row, []);
      if (
        item.status === 'pending' &&
        !this.policy.featureEnabled({ name: 'apply_delivery' }, row)
      ) {
        item.status = 'stale';
      }
      return item;
    });
    const historyItems = await Promise.all(
      history.map(async (row) => {
        const deliveries =
          row.status === 'applied'
            ? await this.execution.getIntentsForChange(userId, row.id)
            : [];
        return siteSummary(row, deliveries);
      }),
    );
    return [...items, ...historyItems];
  }

  private async liveToolSummary(
    tx: Prisma.TransactionClient,
    row: DeliveryChangeRow,
  ) {
    const result = toolSummary(row, []);
    if (result.status !== 'pending') return result;
    const evaluated = await this.revalidate(tx, row);
    return {
      ...result,
      status:
        row.expiresAt <= new Date()
          ? ('expired' as const)
          : evaluated
            ? ('pending' as const)
            : ('stale' as const),
    };
  }

  private async revalidate(
    tx: Prisma.TransactionClient,
    row: DeliveryChangeRow,
  ) {
    if (!this.policy.featureEnabled({ name: 'apply_delivery' }, row)) {
      return null;
    }
    const parsed = deliveryProposePayload.safeParse(row.payload);
    if (!parsed.success || hash(parsed.data) !== row.payloadHash) return null;
    const payload = parsed.data;
    const identity = {
      userId: row.userId,
      clientId: row.clientId,
      authMethod: row.authMethod,
      credentialVersion: row.credentialVersion,
      tokenId: row.tokenId,
    };
    const access = await lockProposalAccess(
      tx,
      identity,
      [...DELIVERY_REQUIRED_SCOPES],
      ['UNIT_SYSTEM'],
      this.oauthAccessLock,
    );
    if (!access || access.label !== row.sourceName) return null;

    const evaluated = await this.evaluatePayload(tx, row.userId, payload);
    if (evaluated.hardBlockers.length > 0) return null;

    const currentReviewHash = hash(
      row.id,
      identity,
      row.source,
      access.label,
      access.settings,
      row.expiresAt,
      row.payloadHash,
      evaluated.facts.binding,
      evaluated.summary,
    );
    if (currentReviewHash !== row.reviewHash) return null;

    return { payload, evaluated };
  }

  async review(
    userId: string,
    id: string,
    submission?: { decision: 'approve' | 'reject'; reviewHash: string },
  ) {
    const txOutcome = await this.db.$transaction(
      async (tx) => {
        if (submission) {
          const deliveryChangeTable = prismaPhysicalTable(
            'McpDeliveryChange',
            't_mcp_delivery_change',
          );
          await tx.$queryRaw`SELECT id FROM ${deliveryChangeTable} WHERE id=${id} AND user_id=${userId} FOR UPDATE`;
        }
        const row = await tx.mcpDeliveryChange.findUnique({
          where: { id, userId },
        });
        if (!row) throw new NotFoundException();
        if (row.status !== 'pending') {
          return {
            row,
            dispatchNow: false,
            overrideStatus: null as null | 'expired' | 'stale',
            reviewHash: undefined as string | undefined,
            summaryOverride: null as DeliveryReviewSummary | null,
          };
        }
        if (submission && row.reviewHash !== submission.reviewHash) {
          throw new ConflictException({
            code: 'STALE_PREVIEW',
            message: 'Review snapshot changed; refresh before confirming.',
          });
        }

        const expired = row.expiresAt <= new Date();
        if (submission && submission.decision === 'reject') {
          const rejected = await tx.mcpDeliveryChange.update({
            where: { id },
            data: {
              decidedAt: new Date(),
              payload: Prisma.DbNull,
              status: expired ? 'expired' : 'rejected',
            },
          });
          return {
            row: rejected,
            dispatchNow: false,
            overrideStatus: null,
            reviewHash: undefined,
            summaryOverride: null,
          };
        }

        const revalidated = !expired ? await this.revalidate(tx, row) : null;
        const state = expired ? 'expired' : !revalidated ? 'stale' : 'pending';

        if (!submission) {
          if (!revalidated || state !== 'pending') {
            return {
              row,
              dispatchNow: false,
              overrideStatus: state as 'expired' | 'stale',
              reviewHash: undefined,
              summaryOverride: null,
            };
          }
          return {
            row,
            dispatchNow: false,
            overrideStatus: null,
            reviewHash: row.reviewHash,
            summaryOverride: revalidated.evaluated.summary,
          };
        }

        if (state !== 'pending' || !revalidated) {
          const updated = await tx.mcpDeliveryChange.update({
            where: { id },
            data: {
              decidedAt: new Date(),
              payload: Prisma.DbNull,
              status: state,
            },
          });
          return {
            row: updated,
            dispatchNow: false,
            overrideStatus: state as 'expired' | 'stale',
            reviewHash: undefined,
            summaryOverride: null,
          };
        }

        const { payload, evaluated } = revalidated;
        const decidedAt = new Date();
        if (decidedAt >= row.expiresAt) {
          throw new ConflictException({
            code: 'STALE_PREVIEW',
            message: 'Request expired before commit.',
          });
        }

        const targetBindings = evaluated.selectedSnapshots.map((snap) => ({
          connectionId: snap.connectionId,
          provider: snap.provider,
          externalAthleteId: snap.externalAthleteId,
          authEpoch: snap.authEpoch,
        }));

        // 1. Update 10 per-workout delivery policy inside the same transaction.
        for (let i = 0; i < evaluated.rawIds.length; i += 1) {
          const rawWorkoutId = evaluated.rawIds[i];
          const workoutRevision = payload.revisions[i];
          if (payload.action === 'send') {
            await this.deliveryPolicy.authorizeExplicitSend(
              {
                userId,
                workoutId: rawWorkoutId,
                workoutRevision,
                targets: targetBindings,
                lossSummaryDigest: evaluated.lossSummaryDigest,
              },
              tx,
            );
          } else {
            await this.deliveryPolicy.authorizeExplicitWithdrawal(
              {
                userId,
                workoutId: rawWorkoutId,
                workoutRevision,
                targets: targetBindings,
              },
              tx,
            );
          }
        }

        const receiptId = randomUUID();
        const actionUpper = payload.action === 'withdraw' ? 'WITHDRAW' : 'SEND';

        // 2. Persist durable delivery intents with stable operation keys & confirmed losses.
        const intentRows = evaluated.rawIds.flatMap((rawWorkoutId, idx) => {
          const workoutRevision = payload.revisions[idx];
          return evaluated.selectedSnapshots.map((snap) => {
            const targetDiffs = evaluated.differences.filter(
              (d) =>
                d.workoutId === `workout:${rawWorkoutId}` &&
                d.targetId === snap.connectionId,
            );
            const targetLossDigest = targetDiffs.length
              ? sha256Hex(targetDiffs)
              : null;
            return {
              id: randomUUID(),
              userId,
              changeId: id,
              changeKind: 'delivery',
              receiptId,
              clientId: row.clientId,
              authMethod: row.authMethod,
              credentialVersion: row.credentialVersion,
              tokenId: row.tokenId,
              workoutId: rawWorkoutId,
              workoutRevision,
              connectionId: snap.connectionId,
              provider: snap.provider,
              externalAthleteId: snap.externalAthleteId ?? null,
              authEpoch: snap.authEpoch ?? null,
              action: actionUpper,
              operationKey: sha256Hex(
                userId,
                rawWorkoutId,
                workoutRevision,
                snap.connectionId,
                actionUpper,
                id,
              ),
              lossSummaryDigest: targetLossDigest,
              acceptDegraded: targetDiffs.length > 0,
              confirmedLosses: targetDiffs.length
                ? (targetDiffs as unknown as Prisma.InputJsonValue)
                : Prisma.DbNull,
              status: 'PENDING',
            };
          });
        });

        if (intentRows.length > 0) {
          await tx.workoutDeliveryIntent.createMany({
            data: intentRows,
          });
        }

        // 3. Persist local write receipt & finalize change row atomically.
        const receiptMeta: DeliveryReceiptMeta = {
          id: receiptId,
          appliedAt: decidedAt.toISOString(),
          action: payload.action,
        };
        const receiptKeyHash = sha256Hex(
          row.clientId,
          row.authMethod,
          row.credentialVersion,
          'propose_delivery',
          row.keyHash,
        );
        await tx.mcpWriteReceipt.create({
          data: {
            userId,
            toolName: 'propose_delivery',
            keyHash: receiptKeyHash,
            payloadHash: sha256Hex(row.payloadHash),
            receipt: {
              changeId: id,
              ...receiptMeta,
            } as unknown as Prisma.InputJsonValue,
          },
        });

        const appliedRow = await tx.mcpDeliveryChange.update({
          where: { id },
          data: {
            status: 'applied',
            decidedAt,
            payload: Prisma.DbNull,
            receiptId,
            receipt: receiptMeta as unknown as Prisma.InputJsonValue,
          },
        });

        return {
          row: appliedRow,
          dispatchNow: true,
          overrideStatus: null,
          reviewHash: undefined,
          summaryOverride: null,
        };
      },
      { isolationLevel: 'ReadCommitted' },
    );

    // Outbound platform requests run strictly AFTER the DB transaction commits!
    let deliveries: DeliveryReceiptItem[] = [];
    if (txOutcome.dispatchNow) {
      if (process.env.MCP_DELIVERY_AUTO_DISPATCH !== 'false') {
        deliveries = await this.execution.dispatchChangeIntents(userId, id);
      } else {
        deliveries = await this.execution.getIntentsForChange(userId, id);
      }
    } else if (txOutcome.row.status === 'applied') {
      deliveries = await this.execution.getIntentsForChange(userId, id);
    }

    const base = siteSummary(txOutcome.row, deliveries);
    if (txOutcome.overrideStatus) {
      return {
        ...base,
        status: txOutcome.overrideStatus,
        ...(txOutcome.overrideStatus === 'stale'
          ? { code: 'STALE_PREVIEW' }
          : {}),
      };
    }
    if (txOutcome.reviewHash) {
      return {
        ...base,
        reviewHash: txOutcome.reviewHash,
        summary: txOutcome.summaryOverride ?? base.summary,
      };
    }
    return base;
  }

  /**
   * Selectively retries only retryable failed delivery targets for an applied change.
   * Never re-dispatches already accepted, withdrawn, queued, or unknown targets.
   */
  async retry(userId: string, id: string) {
    const row = await this.db.mcpDeliveryChange.findUnique({
      where: { id, userId },
      omit: { payload: true },
    });
    if (!row) throw new NotFoundException();
    if (row.status !== 'applied') {
      throw new ConflictException({
        code: 'CONFLICT',
        message: 'Only applied delivery requests can retry failed targets.',
      });
    }
    const { deliveries } = await this.execution.retryFailedForChange(
      userId,
      id,
    );
    return siteSummary(row, deliveries);
  }
}
