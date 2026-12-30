import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { createHash, randomUUID } from 'node:crypto';
import {
  Prisma,
  type CalendarDayMarkerType,
  type McpCalendarChange as CalendarChangeRow,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import {
  PlanStartService,
  type ApprovedCalendarEdit,
  type ApprovedCalendarMarkerEdit,
} from '@/api/plan/application/plan-start.service';
import { isMcpDeliveryGloballyPaused as defaultIsMcpDeliveryGloballyPaused } from '../delivery/delivery-kill-switch';
import {
  AGENT_OAUTH_ACCESS_LOCK,
  DELIVERY_KILL_SWITCH_PORT,
  MCP_WORKOUT_DELIVERY_POLICY,
  type AgentOAuthAccessLockPort,
  type DeliveryKillSwitchPort,
  type McpWorkoutDeliveryPolicyPort,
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
import type { PreviewItem } from '../preview/contract';
import {
  PREVIEW_WARNING_CODES,
  WorkoutPreviewService,
} from '../preview/workout-preview.service';
import {
  calendarEditPayload,
  calendarProposeInputScopes,
  type CalendarChangeReceipt,
  type CalendarEditItem,
  type CalendarEditPayload,
  type CalendarProposeInput,
} from './calendar-change.contract';
import { lockProposalAccess } from './memory-change-access';
import { DeliveryExecutionService } from './delivery-execution.service';
import type { DeliveryReceiptItem } from './delivery-change.contract';

const hash = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('base64url');
const sha256Hex = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');

const REVIEW_ONLY_WARNINGS = PREVIEW_WARNING_CODES;

const staleError = () =>
  new CapabilityError(
    'STALE_PREVIEW',
    'The calendar or delivery settings changed. Preview again and retry.',
  );

function subject(context: Context) {
  const { userId, clientId, authMethod, credentialVersion } = context;
  if (!clientId || !authMethod || !credentialVersion) {
    throw new CapabilityNotFoundError('Request unavailable.');
  }
  return { userId, clientId, authMethod, credentialVersion };
}

function splitEdits(edits: CalendarEditItem[]) {
  const workoutEdits: Array<Exclude<CalendarEditItem, { type: 'marker' }>> = [];
  const markerEdits: Array<{
    date: string;
    expectedType: CalendarDayMarkerType | null;
    nextType: CalendarDayMarkerType | null;
    note?: string | null;
  }> = [];
  for (const edit of edits) {
    if (edit.type === 'marker') {
      markerEdits.push({
        date: edit.date,
        expectedType: edit.expectedType,
        nextType: edit.nextType,
        note: edit.note ?? null,
      });
    } else {
      workoutEdits.push(edit);
    }
  }
  return { workoutEdits, markerEdits };
}

function requiredScopesForPayload(payload: CalendarEditPayload): string[] {
  return [
    'plan:read',
    'plan:propose',
    ...calendarProposeInputScopes(payload as unknown as Record<string, unknown>),
  ];
}

export type CalendarReviewSummary = {
  timezone: string;
  today: string;
  deliveryMode: 'local' | 'only';
  edits: Array<{
    index: number;
    type: 'move' | 'update' | 'add' | 'delete';
    clientWorkoutKey?: string;
    before: {
      itemId: string;
      date: string | null;
      name: string | null;
      sportType: string;
      durationSeconds: number | null;
      revision: number;
    } | null;
    after: {
      date: string | null;
      name: string | null;
      sportType: string;
      durationSeconds: number | null;
    } | null;
    neighbors: Array<{
      itemId: string;
      date: string | null;
      name: string | null;
      sportType: string;
      durationSeconds: number | null;
    }>;
    warnings: string[];
  }>;
  markers: Array<{
    date: string;
    beforeType: CalendarDayMarkerType | null;
    afterType: CalendarDayMarkerType | null;
    note: string | null;
  }>;
  weeklyLoad: Array<{
    weekStart: string;
    beforeDurationSeconds: number;
    afterDurationSeconds: number;
    deltaDurationSeconds: number;
    beforeCount: number;
    afterCount: number;
  }>;
  platforms: Array<{
    targetId: string;
    provider: string;
    region: string;
    status: string;
    automatic: boolean;
    mapped: boolean;
    selected: boolean;
    impact: string;
    compatibility: string | null;
  }>;
  differences: Array<{
    editIndex: number;
    targetId: string;
    code: string;
    path: string;
    severity: 'ERROR' | 'WARNING';
    original: string | null;
    converted: string | null;
  }>;
  warnings: string[];
};

function toolSummary(row: Omit<CalendarChangeRow, 'payload'>) {
  let status = row.status as
    | 'pending'
    | 'rejected'
    | 'expired'
    | 'stale'
    | 'applied';
  if (status === 'pending' && row.expiresAt <= new Date()) {
    status = 'expired';
  }
  const summaryObj = (row.summary ?? null) as CalendarReviewSummary | null;
  const receipt = (row.receipt ?? undefined) as
    | CalendarChangeReceipt
    | undefined;
  return {
    kind: 'calendar' as const,
    changeId: row.id,
    status,
    deliveryMode: row.deliveryMode as 'local' | 'only',
    editCount: row.editCount,
    previewDigest: row.previewDigest,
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

function siteSummary(row: Omit<CalendarChangeRow, 'payload'>) {
  const base = toolSummary(row);
  const summaryObj = (row.summary ?? null) as CalendarReviewSummary | null;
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

function buildReviewSummary(
  payload: CalendarEditPayload,
  evaluated: Awaited<ReturnType<WorkoutPreviewService['evaluate']>>,
  markerEdits: ReturnType<typeof splitEdits>['markerEdits'],
): {
  summary: CalendarReviewSummary;
  hardBlockers: string[];
  lossSummaryDigest: string | null;
} {
  const hardBlockers = new Set<string>();
  const allWarnings = new Set<string>();

  const editItems = evaluated.items.filter(
    (item): item is Extract<PreviewItem, { section: 'edit' }> =>
      item.section === 'edit',
  );
  const neighborItems = evaluated.items.filter(
    (item): item is Extract<PreviewItem, { section: 'candidate' | 'neighbor' }> =>
      item.section === 'neighbor',
  );
  const platformItems = evaluated.items.filter(
    (item): item is Extract<PreviewItem, { section: 'platform' }> =>
      item.section === 'platform',
  );
  const diffItems = evaluated.items.filter(
    (item): item is Extract<PreviewItem, { section: 'difference' }> =>
      item.section === 'difference',
  );

  const edits = editItems.map((item) => {
    const warnings = new Set<string>(item.warnings ?? []);
    for (const w of warnings) allWarnings.add(w);
    for (const code of item.blockers) {
      if (REVIEW_ONLY_WARNINGS.has(code)) {
        warnings.add(code);
        allWarnings.add(code);
      } else {
        hardBlockers.add(code);
      }
    }
    return {
      index: item.index,
      type: item.type,
      ...(item.clientWorkoutKey
        ? { clientWorkoutKey: item.clientWorkoutKey }
        : {}),
      before: item.before
        ? {
            itemId: item.before.itemId,
            date: item.before.date ?? null,
            name: item.before.name ?? null,
            sportType: item.before.sportType,
            durationSeconds: item.before.durationSeconds ?? null,
            revision: item.before.revision,
          }
        : null,
      after: item.after
        ? {
            date: item.after.date ?? null,
            name: item.after.name ?? null,
            sportType: item.after.sportType,
            durationSeconds: item.after.durationSeconds ?? null,
          }
        : null,
      neighbors: neighborItems
        .filter((n) => n.index === item.index)
        .map((n) => ({
          itemId: n.workout.itemId,
          date: n.workout.date,
          name: n.workout.name,
          sportType: n.workout.sportType,
          durationSeconds: n.workout.durationSeconds,
        })),
      warnings: [...warnings],
    };
  });

  for (const mr of evaluated.markerResults) {
    for (const code of mr.blockers) {
      hardBlockers.add(code);
    }
  }

  // Deduplicate platform rows across edits for the site summary, preserving worst impact & compatibility.
  const platformByTarget = new Map<
    string,
    CalendarReviewSummary['platforms'][number]
  >();
  for (const p of platformItems) {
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
        compatibility: p.compatibility,
      });
    } else {
      existing.mapped = existing.mapped || p.mapped;
      existing.selected = existing.selected || p.selected;
      if (p.impact === 'must_preserve') existing.impact = 'must_preserve';
      else if (p.impact === 'must_suppress' && existing.impact === 'none') {
        existing.impact = 'must_suppress';
      }
      if (
        p.compatibility === 'UNSUPPORTED' ||
        (p.compatibility === 'DEGRADED' && existing.compatibility !== 'UNSUPPORTED')
      ) {
        existing.compatibility = p.compatibility;
      }
    }
    if (p.mapped && !p.selected) {
      allWarnings.add('EXISTING_REMOTE_WORKOUT_PRESERVED');
    }
  }

  const differences = diffItems.map((d) => ({
    editIndex: d.index,
    targetId: d.targetId,
    code: d.code,
    path: d.path,
    severity: d.severity,
    original: d.original,
    converted: d.converted,
  }));

  const lossSummaryDigest = differences.length
    ? sha256Hex(differences)
    : null;

  const markers = markerEdits.map((m) => ({
    date: m.date,
    beforeType: m.expectedType,
    afterType: m.nextType,
    note: m.note ?? null,
  }));

  return {
    summary: {
      timezone: evaluated.timezone,
      today: evaluated.today,
      deliveryMode: payload.delivery.mode,
      edits,
      markers,
      weeklyLoad: evaluated.weeklyLoad,
      platforms: [...platformByTarget.values()],
      differences,
      warnings: [...allWarnings],
    },
    hardBlockers: [...hardBlockers],
    lossSummaryDigest,
  };
}

function throwForHardBlockers(blockers: string[]): never {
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
      `External AI can only modify, move, or delete workouts created by an external AI (origin=EXTERNAL_AI). Workouts created in Trainingload.ai or synced from third-party platforms are read-only.${suffix}`,
    );
  }
  if (
    blockers.includes('DRAFT_CONFLICT') ||
    blockers.includes('COACH_LOCKED')
  ) {
    throw new CapabilityError(
      'DRAFT_CONFLICT',
      `An active Coach working draft overlaps this workout or date. Resolve or discard the working draft in Trainingload.ai before applying a calendar change.${suffix}`,
    );
  }
  if (blockers.includes('AUTO_EXPORT_CONFLICT')) {
    throw new CapabilityError(
      'AUTO_EXPORT_CONFLICT',
      `An in-flight sync on another platform cannot be cancelled safely. Wait for it to finish and preview again.${suffix}`,
    );
  }
  if (
    blockers.includes('STALE_REVISION') ||
    blockers.includes('MARKER_MISMATCH')
  ) {
    throw new CapabilityError(
      'STALE_PREVIEW',
      `The calendar changed since you read it. Refresh read_calendar and preview again.${suffix}`,
    );
  }
  if (blockers.includes('MARKER_CONFLICT')) {
    throw new CapabilityError(
      'MARKER_CONFLICT',
      `Cannot place a blocking day marker on a date that still has a planned workout.${suffix}`,
    );
  }
  throw new CapabilityInputError(
    `Calendar change cannot be applied: ${blockers.join(', ')}`,
  );
}

@Injectable()
export class CalendarChangesService {
  constructor(
    private readonly policy: CapabilityPolicyService,
    private readonly db: PrismaService,
    private readonly previewService: WorkoutPreviewService,
    private readonly planStart: PlanStartService,
    @Inject(MCP_WORKOUT_DELIVERY_POLICY)
    private readonly deliveryPolicy: McpWorkoutDeliveryPolicyPort,
    @Optional() private readonly deliveryExecution?: DeliveryExecutionService,
    @Optional()
    @Inject(DELIVERY_KILL_SWITCH_PORT)
    private readonly killSwitch?: DeliveryKillSwitchPort,
    @Optional()
    @Inject(AGENT_OAUTH_ACCESS_LOCK)
    private readonly oauthAccessLock?: AgentOAuthAccessLockPort,
  ) {}

  private isDeliveryGloballyPaused(): boolean {
    return typeof this.killSwitch?.isMcpDeliveryGloballyPaused === 'function'
      ? this.killSwitch.isMcpDeliveryGloballyPaused()
      : defaultIsMcpDeliveryGloballyPaused();
  }

  async apply(context: Context, input: CalendarProposeInput) {
    const { requestKey, previewDigest, ...payload } = input;
    const owner = subject(context);
    if (!context.tokenId) throw staleError();
    const keyHash = hash(
      'apply_calendar_change',
      owner.authMethod,
      requestKey,
    );
    const payloadHash = hash(payload);
    const identity = { ...owner, tokenId: context.tokenId };
    const reqScopes = requiredScopesForPayload(payload);

    const txResult = await this.db.$transaction(
      async (tx) => {
        const access = await lockProposalAccess(
          tx,
          identity,
          reqScopes,
          ['UNIT_SYSTEM', 'TIMEZONE'],
          this.oauthAccessLock,
        );
        if (!access) throw staleError();

        const existing = await tx.mcpCalendarChange.findFirst({
          where: { ...owner, keyHash },
        });
        if (existing) {
          if (existing.payloadHash !== payloadHash) {
            throw new CapabilityError(
              'KEY_CONFLICT',
              'This request key was already used for a different calendar change.',
            );
          }
          return {
            response: await this.liveToolSummary(tx, existing),
            changeId: existing.id,
            dispatchNow: false,
          };
        }

        const { workoutEdits, markerEdits } = splitEdits(payload.edits);
        const evalContext: Context = {
          ...context,
          scopes: access.scopes,
        };
        const evaluated = await this.previewService.evaluate(
          tx,
          evalContext,
          {
            edits: workoutEdits,
            delivery: payload.delivery,
          },
          new Date(),
          {
            enforceDeliveryPolicyUnverified: false,
            includeDeliveryFactsWithoutProfileScope: true,
            markerEdits: markerEdits.map(({ date, expectedType, nextType }) => ({
              date,
              expectedType,
              nextType,
            })),
          },
        );

        if (
          previewDigest &&
          previewDigest !== evaluated.baseline &&
          previewDigest !== evaluated.previewWorkoutsBaseline
        ) {
          throw staleError();
        }

        const { summary, hardBlockers, lossSummaryDigest } = buildReviewSummary(
          payload,
          evaluated,
          markerEdits,
        );
        if (hardBlockers.length > 0) {
          throwForHardBlockers(hardBlockers);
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
          evaluated.today,
          evaluated.timezone,
          evaluated.facts?.binding ?? null,
          summary,
        );

        const publicWorkoutEdits: ApprovedCalendarEdit[] = workoutEdits.map(
          (edit, idx) => {
            const rawEdit = evaluated.rawEdits[idx];
            if (edit.type === 'delete') {
              const rawId = edit.workoutId.split(':')[1];
              return {
                kind: 'DELETE',
                workoutId: rawId,
                expectedRevision: edit.expectedRevision,
              } as ApprovedCalendarEdit;
            }
            if (edit.type === 'move') {
              const rawId = edit.workoutId.split(':')[1];
              return {
                kind: 'UPDATE',
                workoutId: rawId,
                expectedRevision: edit.expectedRevision,
                targetDate: edit.toDate,
              };
            }
            const definition = {
              kind: (edit.workout.sportType === 'STRENGTH'
                ? 'STRENGTH'
                : 'ENDURANCE') as 'STRENGTH' | 'ENDURANCE',
              version: 1 as const,
              source: 'TEXT' as const,
              text: edit.workout.workoutText,
            };
            const workoutPayload = {
              sportType: edit.workout.sportType,
              name: edit.workout.name,
              poolLength: edit.workout.options?.poolLength,
              poolLengthUnit: edit.workout.options?.poolLengthUnit,
              definition,
            };
            if (edit.type === 'add') {
              return {
                kind: 'ADD',
                candidateKey: edit.clientWorkoutKey,
                targetDate: edit.toDate,
                workout: workoutPayload,
              } as ApprovedCalendarEdit;
            }
            const rawId = edit.workoutId.split(':')[1];
            const currentDate = rawEdit?.before?.date ?? evaluated.today;
            return {
              kind: 'UPDATE',
              workoutId: rawId,
              expectedRevision: edit.expectedRevision,
              targetDate: currentDate,
              workout: workoutPayload,
            } as ApprovedCalendarEdit;
          },
        );

        const publicMarkerEdits: ApprovedCalendarMarkerEdit[] = markerEdits.map(
          (m) => ({
            date: m.date,
            expectedType: m.expectedType,
            nextType: m.nextType,
            note: m.note ?? null,
          }),
        );

        // 1. Atomic Public calendar + marker mutation inside the SAME transaction!
        const applied = await this.planStart.applyApprovedCalendarEdits(
          owner.userId,
          {
            adjustmentId: id,
            workoutEdits: publicWorkoutEdits,
            markerEdits: publicMarkerEdits,
            expectedToday: evaluated.today,
            expectedTimezone: evaluated.timezone,
            actorOrigin: 'EXTERNAL_AI',
          },
          tx,
        );

        const touchedWorkoutIds = new Set(
          workoutEdits.flatMap((e) =>
            e.type === 'add' || e.type === 'delete'
              ? []
              : [e.workoutId.split(':')[1]],
          ),
        );
        const addedKeys = new Set(
          workoutEdits.flatMap((e) =>
            e.type === 'add' ? [e.clientWorkoutKey] : [],
          ),
        );
        const affectedWorkouts = applied.identityMap.filter(
          (entry) =>
            (entry.sourceWorkoutId &&
              touchedWorkoutIds.has(entry.sourceWorkoutId)) ||
            (entry.candidateKey && addedKeys.has(entry.candidateKey)),
        );

        // 2. Persist 10's per-workout delivery policy in the SAME transaction!
        const selectedTargetIds =
          payload.delivery.mode === 'only' ? payload.delivery.targets : [];
        const targetById = new Map(
          (evaluated.facts?.targetSnapshots ?? []).map((t) => [
            t.connectionId,
            t,
          ]),
        );
        const allowedTargets = selectedTargetIds.map((connectionId) => {
          const snap = targetById.get(connectionId);
          if (!snap) {
            throw staleError();
          }
          return {
            connectionId: snap.connectionId,
            provider: snap.provider,
            externalAthleteId: snap.externalAthleteId,
            authEpoch: snap.authEpoch,
          };
        });

        for (const entry of affectedWorkouts) {
          await this.deliveryPolicy.setPolicy(
            {
              userId: owner.userId,
              workoutId: entry.workoutId,
              workoutRevision: entry.revision,
              mode: payload.delivery.mode === 'only' ? 'ONLY' : 'LOCAL',
              allowedTargets,
              lossSummaryDigest,
              preservePriorWithdrawals: Boolean(entry.sourceWorkoutId),
            },
            tx,
          );
        }

        const receiptId = randomUUID();

        // 3. Persist durable pending delivery intents (dispatched strictly after commit)
        const intentRows =
          payload.delivery.mode === 'only'
            ? affectedWorkouts.flatMap((entry) =>
                allowedTargets.map((target) => {
                  const targetDiffs = summary.differences.filter(
                    (d) => d.targetId === target.connectionId,
                  );
                  return {
                    id: randomUUID(),
                    userId: owner.userId,
                    changeId: id,
                    changeKind: 'calendar',
                    receiptId,
                    clientId: identity.clientId,
                    authMethod: identity.authMethod,
                    credentialVersion: identity.credentialVersion,
                    tokenId: identity.tokenId,
                    workoutId: entry.workoutId,
                    workoutRevision: entry.revision,
                    connectionId: target.connectionId,
                    provider: target.provider,
                    externalAthleteId: target.externalAthleteId ?? null,
                    authEpoch: target.authEpoch ?? null,
                    action: 'SEND',
                    operationKey: sha256Hex(
                      owner.userId,
                      entry.workoutId,
                      entry.revision,
                      target.connectionId,
                      'SEND',
                      id,
                    ),
                    lossSummaryDigest,
                    acceptDegraded: targetDiffs.length > 0,
                    confirmedLosses: targetDiffs.length
                      ? (targetDiffs as unknown as Prisma.InputJsonValue)
                      : Prisma.DbNull,
                    status: 'PENDING',
                  };
                }),
              )
            : [];

        if (intentRows.length > 0) {
          await tx.workoutDeliveryIntent.createMany({
            data: intentRows,
          });
        }

        // 4. Write local operation receipt & applied change record atomically!
        const receipt: CalendarChangeReceipt = {
          id: receiptId,
          appliedAt: decidedAt.toISOString(),
          planId: applied.planId,
          deliveryMode: payload.delivery.mode,
          changedWorkoutCount: applied.changedWorkoutCount,
          addedWorkoutCount: applied.addedWorkoutCount,
          ...(applied.deletedWorkoutCount > 0
            ? { deletedWorkoutCount: applied.deletedWorkoutCount }
            : {}),
          markerChangeCount: applied.markerChanges.length,
          workouts: affectedWorkouts.map((entry) => ({
            workoutId: entry.workoutId,
            sourceWorkoutId: entry.sourceWorkoutId,
            clientWorkoutKey: entry.candidateKey,
            scheduledDate: entry.scheduledDate,
            revision: entry.revision,
          })),
          markers: applied.markerChanges.map((m) => ({
            date: m.date,
            beforeType: m.beforeType,
            afterType: m.afterType,
          })),
          pendingDeliveryCount: intentRows.length,
        };

        const receiptKeyHash = sha256Hex(
          identity.clientId,
          identity.authMethod,
          identity.credentialVersion,
          'apply_calendar_change',
          keyHash,
        );
        await tx.mcpWriteReceipt.create({
          data: {
            userId: owner.userId,
            toolName: 'apply_calendar_change',
            keyHash: receiptKeyHash,
            payloadHash,
            receipt: {
              changeId: id,
              receipt,
            } as unknown as Prisma.InputJsonValue,
          },
        });

        const row = await tx.mcpCalendarChange.create({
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
            previewDigest: evaluated.baseline,
            timezone: evaluated.timezone,
            today: evaluated.today,
            deliveryMode: payload.delivery.mode,
            editCount: payload.edits.length,
            payload: Prisma.DbNull,
            summary: summary as unknown as Prisma.InputJsonValue,
            receiptId,
            receipt: receipt as unknown as Prisma.InputJsonValue,
            expiresAt: decidedAt,
          },
        });

        return {
          response: toolSummary(row),
          changeId: id,
          dispatchNow: intentRows.length > 0,
        };
      },
      { timeout: 30000 },
    );

    let deliveries: DeliveryReceiptItem[] = [];
    if (this.deliveryExecution) {
      if (
        txResult.dispatchNow &&
        !this.isDeliveryGloballyPaused() &&
        process.env.MCP_DELIVERY_AUTO_DISPATCH !== 'false'
      ) {
        deliveries = await this.deliveryExecution.dispatchChangeIntents(
          owner.userId,
          txResult.changeId,
        );
      } else if (txResult.response.status === 'applied') {
        deliveries = await this.deliveryExecution.getIntentsForChange(
          owner.userId,
          txResult.changeId,
        );
      }
    }

    if (deliveries.length > 0 && txResult.response.receipt) {
      return {
        ...txResult.response,
        receipt: {
          ...txResult.response.receipt,
          pendingDeliveryCount: deliveries.filter(
            (d) => d.status === 'pending' || d.status === 'queued',
          ).length,
          deliveries,
        },
      };
    }
    return txResult.response;
  }

  async propose(context: Context, input: CalendarProposeInput) {
    const { requestKey, previewDigest, ...payload } = input;
    const owner = subject(context);
    if (!context.tokenId) throw staleError();
    const keyHash = hash(
      'propose_calendar_change',
      owner.authMethod,
      requestKey,
    );
    const payloadHash = hash(payload);
    const identity = { ...owner, tokenId: context.tokenId };
    const reqScopes = requiredScopesForPayload(payload);

    return this.db.$transaction(async (tx) => {
      const access = await lockProposalAccess(
        tx,
        identity,
        reqScopes,
        ['UNIT_SYSTEM'],
        this.oauthAccessLock,
      );
      if (!access) throw staleError();

      const existing = await tx.mcpCalendarChange.findFirst({
        where: { ...owner, keyHash },
      });
      if (existing) {
        if (existing.payloadHash !== payloadHash) {
          throw new CapabilityError(
            'KEY_CONFLICT',
            'This request key was already used for a different calendar change.',
          );
        }
        return this.liveToolSummary(tx, existing);
      }

      const { workoutEdits, markerEdits } = splitEdits(payload.edits);
      const evalContext: Context = {
        ...context,
        scopes: access.scopes,
      };
      const evaluated = await this.previewService.evaluate(
        tx,
        evalContext,
        {
          edits: workoutEdits,
          delivery: payload.delivery,
        },
        new Date(),
        {
          enforceDeliveryPolicyUnverified: false,
          includeDeliveryFactsWithoutProfileScope: true,
          markerEdits: markerEdits.map(({ date, expectedType, nextType }) => ({
            date,
            expectedType,
            nextType,
          })),
        },
      );

      if (
        previewDigest &&
        previewDigest !== evaluated.baseline &&
        previewDigest !== evaluated.previewWorkoutsBaseline
      ) {
        throw staleError();
      }

      const { summary, hardBlockers } = buildReviewSummary(
        payload,
        evaluated,
        markerEdits,
      );
      if (hardBlockers.length > 0) {
        throwForHardBlockers(hardBlockers);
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
        evaluated.today,
        evaluated.timezone,
        evaluated.facts?.binding ?? null,
        summary,
      );

      const row = await tx.mcpCalendarChange.create({
        data: {
          ...identity,
          id,
          source,
          sourceName: access.label,
          keyHash,
          payloadHash,
          reviewHash,
          previewDigest: evaluated.baseline,
          timezone: evaluated.timezone,
          today: evaluated.today,
          deliveryMode: payload.delivery.mode,
          editCount: payload.edits.length,
          payload: payload as unknown as Prisma.InputJsonValue,
          summary: summary as unknown as Prisma.InputJsonValue,
          expiresAt,
        },
      });
      return toolSummary(row);
    });
  }

  async status(context: Context, id: string) {
    if (!context.scopes.includes('plan:read')) return null;
    const result = await this.db.$transaction(async (tx) => {
      const row = await tx.mcpCalendarChange.findUnique({
        where: { id, ...subject(context) },
      });
      if (!row) return null;
      return this.liveToolSummary(tx, row);
    });
    if (!result) return null;
    if (
      result.status === 'applied' &&
      result.receipt &&
      this.deliveryExecution
    ) {
      const deliveries = await this.deliveryExecution.getIntentsForChange(
        context.userId,
        id,
      );
      if (deliveries.length > 0) {
        return {
          ...result,
          receipt: {
            ...result.receipt,
            pendingDeliveryCount: deliveries.filter(
              (d) => d.status === 'pending' || d.status === 'queued',
            ).length,
            deliveries,
          },
        };
      }
    }
    return result;
  }

  async existsForUser(userId: string, id: string) {
    const row = await this.db.mcpCalendarChange.findUnique({
      where: { id, userId },
      select: { id: true },
    });
    return !!row;
  }

  @Interval(60_000)
  async expire() {
    await this.db.mcpCalendarChange.updateMany({
      where: { status: 'pending', expiresAt: { lte: new Date() } },
      data: {
        status: 'expired',
        payload: Prisma.DbNull,
        decidedAt: new Date(),
      },
    });
  }

  async list(userId: string) {
    const changes = this.db.mcpCalendarChange;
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
      const item = siteSummary(row);
      if (
        item.status === 'pending' &&
        !this.policy.featureEnabled({ name: 'apply_calendar_change' }, row)
      ) {
        item.status = 'stale';
      }
      return item;
    });
    return [...items, ...history.map(siteSummary)];
  }

  private async liveToolSummary(
    tx: Prisma.TransactionClient,
    row: CalendarChangeRow,
  ) {
    const result = toolSummary(row);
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
    row: CalendarChangeRow,
  ) {
    if (!this.policy.featureEnabled({ name: 'apply_calendar_change' }, row)) {
      return null;
    }
    const parsed = calendarEditPayload.safeParse(row.payload);
    if (!parsed.success || hash(parsed.data) !== row.payloadHash) return null;
    const payload = parsed.data;
    const identity = {
      userId: row.userId,
      clientId: row.clientId,
      authMethod: row.authMethod,
      credentialVersion: row.credentialVersion,
      tokenId: row.tokenId,
    };
    const reqScopes = requiredScopesForPayload(payload);
    const access = await lockProposalAccess(
      tx,
      identity,
      reqScopes,
      ['UNIT_SYSTEM', 'TIMEZONE'],
      this.oauthAccessLock,
    );
    if (!access || access.label !== row.sourceName) return null;

    const { workoutEdits, markerEdits } = splitEdits(payload.edits);
    const evalContext: Context = {
      userId: row.userId,
      scopes: access.scopes,
      authChallenge: () => '',
      signal: new AbortController().signal,
      authMethod: row.authMethod as 'oauth2' | 'personal_access_token',
      clientId: row.clientId,
      tokenId: row.tokenId,
      credentialVersion: row.credentialVersion,
      source: row.source as 'mcp' | 'actions',
    };
    const evaluated = await this.previewService.evaluate(
      tx,
      evalContext,
      {
        edits: workoutEdits,
        delivery: payload.delivery,
      },
      new Date(),
      {
        enforceDeliveryPolicyUnverified: false,
        includeDeliveryFactsWithoutProfileScope: true,
        markerEdits: markerEdits.map(({ date, expectedType, nextType }) => ({
          date,
          expectedType,
          nextType,
        })),
      },
    );

    if (evaluated.today !== row.today || evaluated.timezone !== row.timezone) {
      return null;
    }

    const { summary, hardBlockers, lossSummaryDigest } = buildReviewSummary(
      payload,
      evaluated,
      markerEdits,
    );
    if (hardBlockers.length > 0) return null;

    const currentReviewHash = hash(
      row.id,
      identity,
      row.source,
      access.label,
      access.settings,
      row.expiresAt,
      row.payloadHash,
      evaluated.today,
      evaluated.timezone,
      evaluated.facts?.binding ?? null,
      summary,
    );
    if (currentReviewHash !== row.reviewHash) return null;

    return {
      payload,
      workoutEdits,
      markerEdits,
      evaluated,
      summary,
      lossSummaryDigest,
    };
  }

  async review(
    userId: string,
    id: string,
    submission?: { decision: 'approve' | 'reject'; reviewHash: string },
  ) {
    const txResult = await this.db.$transaction(
      async (tx) => {
        if (submission) {
          const calendarChangeTable = prismaPhysicalTable(
            'McpCalendarChange',
            't_mcp_calendar_change',
          );
          await tx.$queryRaw`SELECT id FROM ${calendarChangeTable} WHERE id=${id} AND user_id=${userId} FOR UPDATE`;
        }
        const row = await tx.mcpCalendarChange.findUnique({
          where: { id, userId },
        });
        if (!row) throw new NotFoundException();
        // Idempotent return on double-click / crash-recovery after commit!
        if (row.status !== 'pending') {
          return {
            response: siteSummary(row),
            dispatchNow: false,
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
          const rejected = await tx.mcpCalendarChange.update({
            where: { id },
            data: {
              decidedAt: new Date(),
              payload: Prisma.DbNull,
              status: expired ? 'expired' : 'rejected',
            },
          });
          return {
            response: siteSummary(rejected),
            dispatchNow: false,
          };
        }

        const revalidated = !expired ? await this.revalidate(tx, row) : null;
        const state = expired ? 'expired' : !revalidated ? 'stale' : 'pending';

        if (!submission) {
          if (!revalidated || state !== 'pending') {
            return {
              response: {
                ...siteSummary(row),
                status: state,
                ...(state === 'stale' ? { code: 'STALE_PREVIEW' } : {}),
              },
              dispatchNow: false,
            };
          }
          return {
            response: {
              ...siteSummary(row),
              reviewHash: row.reviewHash,
              summary: revalidated.summary,
            },
            dispatchNow: false,
          };
        }

        if (state !== 'pending' || !revalidated) {
          const updated = await tx.mcpCalendarChange.update({
            where: { id },
            data: {
              decidedAt: new Date(),
              payload: Prisma.DbNull,
              status: state,
            },
          });
          return {
            response: {
              ...siteSummary(updated),
              ...(state === 'stale' ? { code: 'STALE_PREVIEW' } : {}),
            },
            dispatchNow: false,
          };
        }

        // Convert validated edits into Public PlanStartService.applyApprovedCalendarEdits inputs.
        const publicWorkoutEdits: ApprovedCalendarEdit[] =
          revalidated.workoutEdits.map((edit, idx) => {
            const rawEdit = revalidated.evaluated.rawEdits[idx];
            if (edit.type === 'delete') {
              const rawId = edit.workoutId.split(':')[1];
              return {
                kind: 'DELETE',
                workoutId: rawId,
                expectedRevision: edit.expectedRevision,
              } as ApprovedCalendarEdit;
            }
            if (edit.type === 'move') {
              const rawId = edit.workoutId.split(':')[1];
              return {
                kind: 'UPDATE',
                workoutId: rawId,
                expectedRevision: edit.expectedRevision,
                targetDate: edit.toDate,
              };
            }
            const definition = {
              kind: (edit.workout.sportType === 'STRENGTH'
                ? 'STRENGTH'
                : 'ENDURANCE') as 'STRENGTH' | 'ENDURANCE',
              version: 1 as const,
              source: 'TEXT' as const,
              text: edit.workout.workoutText,
            };
            const workoutPayload = {
              sportType: edit.workout.sportType,
              name: edit.workout.name,
              poolLength: edit.workout.options?.poolLength,
              poolLengthUnit: edit.workout.options?.poolLengthUnit,
              definition,
            };
            if (edit.type === 'add') {
              return {
                kind: 'ADD',
                candidateKey: edit.clientWorkoutKey,
                targetDate: edit.toDate,
                workout: workoutPayload,
              } as ApprovedCalendarEdit;
            }
            const rawId = edit.workoutId.split(':')[1];
            const currentDate = rawEdit?.before?.date ?? revalidated.evaluated.today;
            return {
              kind: 'UPDATE',
              workoutId: rawId,
              expectedRevision: edit.expectedRevision,
              targetDate: currentDate,
              workout: workoutPayload,
            } as ApprovedCalendarEdit;
          });

        const publicMarkerEdits: ApprovedCalendarMarkerEdit[] =
          revalidated.markerEdits.map((m) => ({
            date: m.date,
            expectedType: m.expectedType,
            nextType: m.nextType,
            note: m.note ?? null,
          }));

        // 1. Atomic Public calendar + marker mutation inside the SAME transaction!
        const applied = await this.planStart.applyApprovedCalendarEdits(
          userId,
          {
            adjustmentId: id,
            workoutEdits: publicWorkoutEdits,
            markerEdits: publicMarkerEdits,
            expectedToday: row.today,
            expectedTimezone: row.timezone,
            actorOrigin: 'EXTERNAL_AI',
          },
          tx,
        );

        const decidedAt = new Date();
        if (decidedAt >= row.expiresAt) {
          throw new ConflictException({
            code: 'STALE_PREVIEW',
            message: 'Request expired before commit.',
          });
        }

        // Determine the affected workout IDs and new revisions from Public readback identityMap.
        const touchedWorkoutIds = new Set(
          revalidated.workoutEdits.flatMap((e) =>
            e.type === 'add' || e.type === 'delete'
              ? []
              : [e.workoutId.split(':')[1]],
          ),
        );
        const addedKeys = new Set(
          revalidated.workoutEdits.flatMap((e) =>
            e.type === 'add' ? [e.clientWorkoutKey] : [],
          ),
        );
        const affectedWorkouts = applied.identityMap.filter(
          (entry) =>
            (entry.sourceWorkoutId &&
              touchedWorkoutIds.has(entry.sourceWorkoutId)) ||
            (entry.candidateKey && addedKeys.has(entry.candidateKey)),
        );

        // 2. Persist 10's per-workout delivery policy in the SAME transaction!
        const selectedTargetIds =
          revalidated.payload.delivery.mode === 'only'
            ? revalidated.payload.delivery.targets
            : [];
        const targetById = new Map(
          (revalidated.evaluated.facts?.targetSnapshots ?? []).map((t) => [
            t.connectionId,
            t,
          ]),
        );
        const allowedTargets = selectedTargetIds.map((connectionId) => {
          const snap = targetById.get(connectionId);
          if (!snap) {
            throw new ConflictException({
              code: 'STALE_PREVIEW',
              message: 'Selected target connection is no longer available.',
            });
          }
          return {
            connectionId: snap.connectionId,
            provider: snap.provider,
            externalAthleteId: snap.externalAthleteId,
            authEpoch: snap.authEpoch,
          };
        });

        for (const entry of affectedWorkouts) {
          await this.deliveryPolicy.setPolicy(
            {
              userId,
              workoutId: entry.workoutId,
              workoutRevision: entry.revision,
              mode:
                revalidated.payload.delivery.mode === 'only' ? 'ONLY' : 'LOCAL',
              allowedTargets,
              lossSummaryDigest: revalidated.lossSummaryDigest,
              preservePriorWithdrawals: Boolean(entry.sourceWorkoutId),
            },
            tx,
          );
        }

        const receiptId = randomUUID();

        // 3. Persist durable pending delivery intents (dispatched strictly after commit when 12 execution is enabled)
        const intentRows =
          revalidated.payload.delivery.mode === 'only'
            ? affectedWorkouts.flatMap((entry) =>
                allowedTargets.map((target) => {
                  const targetDiffs = revalidated.summary.differences.filter(
                    (d) => d.targetId === target.connectionId,
                  );
                  return {
                    id: randomUUID(),
                    userId,
                    changeId: id,
                    changeKind: 'calendar',
                    receiptId,
                    clientId: row.clientId,
                    authMethod: row.authMethod,
                    credentialVersion: row.credentialVersion,
                    tokenId: row.tokenId,
                    workoutId: entry.workoutId,
                    workoutRevision: entry.revision,
                    connectionId: target.connectionId,
                    provider: target.provider,
                    externalAthleteId: target.externalAthleteId ?? null,
                    authEpoch: target.authEpoch ?? null,
                    action: 'SEND',
                    operationKey: sha256Hex(
                      userId,
                      entry.workoutId,
                      entry.revision,
                      target.connectionId,
                      'SEND',
                      id,
                    ),
                    lossSummaryDigest: revalidated.lossSummaryDigest,
                    acceptDegraded: targetDiffs.length > 0,
                    confirmedLosses: targetDiffs.length
                      ? (targetDiffs as unknown as Prisma.InputJsonValue)
                      : Prisma.DbNull,
                    status: 'PENDING',
                  };
                }),
              )
            : [];

        if (intentRows.length > 0) {
          await tx.workoutDeliveryIntent.createMany({
            data: intentRows,
          });
        }

        // 4. Write local operation receipt (scoped by grant instance + operation) & finalize change row!
        const receipt: CalendarChangeReceipt = {
          id: receiptId,
          appliedAt: decidedAt.toISOString(),
          planId: applied.planId,
          deliveryMode: revalidated.payload.delivery.mode,
          changedWorkoutCount: applied.changedWorkoutCount,
          addedWorkoutCount: applied.addedWorkoutCount,
          ...(applied.deletedWorkoutCount > 0
            ? { deletedWorkoutCount: applied.deletedWorkoutCount }
            : {}),
          markerChangeCount: applied.markerChanges.length,
          workouts: affectedWorkouts.map((entry) => ({
            workoutId: entry.workoutId,
            sourceWorkoutId: entry.sourceWorkoutId,
            clientWorkoutKey: entry.candidateKey,
            scheduledDate: entry.scheduledDate,
            revision: entry.revision,
          })),
          markers: applied.markerChanges.map((m) => ({
            date: m.date,
            beforeType: m.beforeType,
            afterType: m.afterType,
          })),
          pendingDeliveryCount: intentRows.length,
        };

        const receiptKeyHash = sha256Hex(
          row.clientId,
          row.authMethod,
          row.credentialVersion,
          'propose_calendar_change',
          row.keyHash,
        );
        await tx.mcpWriteReceipt.create({
          data: {
            userId,
            toolName: 'propose_calendar_change',
            keyHash: receiptKeyHash,
            payloadHash: row.payloadHash,
            receipt: {
              changeId: id,
              receipt,
            } as unknown as Prisma.InputJsonValue,
          },
        });

        const updated = await tx.mcpCalendarChange.update({
          where: { id },
          data: {
            decidedAt,
            payload: Prisma.DbNull,
            summary: revalidated.summary as unknown as Prisma.InputJsonValue,
            status: 'applied',
            receiptId,
            receipt: receipt as unknown as Prisma.InputJsonValue,
          },
        });

        return {
          response: siteSummary(updated),
          dispatchNow: intentRows.length > 0,
        };
      },
      { timeout: 30000 },
    );

    let deliveries: DeliveryReceiptItem[] = [];
    if (this.deliveryExecution) {
      if (
        txResult.dispatchNow &&
        !this.isDeliveryGloballyPaused() &&
        process.env.MCP_DELIVERY_AUTO_DISPATCH !== 'false'
      ) {
        deliveries = await this.deliveryExecution.dispatchChangeIntents(
          userId,
          id,
        );
      } else if (txResult.response.status === 'applied') {
        deliveries = await this.deliveryExecution.getIntentsForChange(
          userId,
          id,
        );
      }
    }

    if (deliveries.length > 0 && txResult.response.receipt) {
      return {
        ...txResult.response,
        receipt: {
          ...txResult.response.receipt,
          pendingDeliveryCount: deliveries.filter(
            (d) => d.status === 'pending' || d.status === 'queued',
          ).length,
          deliveries,
        },
      };
    }
    return txResult.response;
  }

  async retry(userId: string, id: string) {
    const row = await this.db.mcpCalendarChange.findUnique({
      where: { id, userId },
      omit: { payload: true },
    });
    if (!row) throw new NotFoundException();
    if (row.status !== 'applied' || !this.deliveryExecution) {
      throw new ConflictException({
        code: 'CONFLICT',
        message: 'Only applied calendar changes with delivery intents can retry.',
      });
    }
    const { deliveries } = await this.deliveryExecution.retryFailedForChange(
      userId,
      id,
    );
    const base = siteSummary(row);
    if (base.receipt) {
      return {
        ...base,
        receipt: {
          ...base.receipt,
          pendingDeliveryCount: deliveries.filter(
            (d) => d.status === 'pending' || d.status === 'queued',
          ).length,
          deliveries,
        },
      };
    }
    return base;
  }
}
