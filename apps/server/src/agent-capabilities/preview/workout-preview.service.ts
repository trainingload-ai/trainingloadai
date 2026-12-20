import { createHash } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CalendarDayMarkerType, Prisma, SportType } from '@prisma/client';
import {
  PlanDeliveryReadService,
  type PlanDeliverySnapshot,
} from '@/api/plan/application/plan-delivery-read.service';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import {
  isWorkoutMutableByOrigin,
  normalizeWorkoutOrigin,
} from '@/api/plan/application/plan-workout-mutability.policy';
import {
  resolveEffectiveZonesForSport,
  type ResolvedZoneGroup,
} from '@/api/training-evidence';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import { PrismaService } from '@/prisma/prisma.service';
import type {
  EndurancePlanBlock,
  EnduranceWorkRestBlock,
  EnduranceWorkRestStep,
  EnduranceWorkoutIrV1,
  EnduranceWorkoutStepTarget,
} from '@shared/endurance-workout-ir';
import type { AgentCapabilityExecutionContext as Context } from '../capability.types';
import { readPermissions } from '../read-permissions';
import { evidencePage } from '../context/evidence-page';
import { activityLink } from '../context/calendar';
import {
  DELIVERY_KILL_SWITCH_PORT,
  WORKOUT_CONVERSION_EXTRA_COMPILERS,
  type DeliveryKillSwitchPort,
  type WorkoutConversionExtraCompilersPort,
} from '../ports/agent-capabilities-extensions.port';
import { deliveryFacts } from './delivery-facts';
import { PreviewConversion } from './conversion';
import type { PreviewInput, PreviewItem } from './contract';

type Calendar = Awaited<ReturnType<PlanQueryService['previewCalendar']>>;
type Edit = Parameters<PlanQueryService['previewCalendar']>[1]['edits'][number];

function course({
  id,
  independent,
  origin: rawOrigin,
  sourceProvider: _sourceProvider,
  ...rest
}: NonNullable<Calendar['edits'][number]['before']>) {
  const origin = normalizeWorkoutOrigin(rawOrigin);
  return {
    ...rest,
    origin,
    readOnly: !isWorkoutMutableByOrigin(origin, 'EXTERNAL_AI'),
    itemId: (independent ? 'independent:' : 'workout:') + id,
  };
}

type InputEdit = PreviewInput['edits'][number];
type Definition = ReturnType<WorkoutDefinitionService['resolve']>;

function calendarEdit(edit: InputEdit, definition: Definition | null): Edit {
  if ('fromDate' in edit) {
    return {
      type: 'move',
      fromDate: edit.fromDate,
      name: edit.name,
      toDate: edit.toDate,
    };
  }
  const workout =
    'workout' in edit
      ? {
          name: edit.workout.name,
          sportType: edit.workout.sportType,
          durationSeconds: definition?.summary.durationSeconds ?? null,
        }
      : null;
  if (edit.type === 'add') {
    return {
      type: 'add',
      clientWorkoutKey: edit.clientWorkoutKey,
      toDate: edit.toDate,
      workout,
    };
  }
  const [kind, workoutId] = edit.workoutId.split(':');
  const source = {
    workoutId,
    independent: kind === 'independent',
    expectedRevision: edit.expectedRevision,
  };
  if (edit.type === 'delete') {
    return { ...source, type: 'delete' };
  }
  return edit.type === 'move'
    ? { ...source, type: 'move', toDate: edit.toDate }
    : { ...source, type: 'update', workout };
}

function hasSuspiciousMinuteDistanceUnit(
  edit: InputEdit,
  definition: Definition | null,
): boolean {
  if (!('workout' in edit) || edit.workout.sportType === 'STRENGTH') {
    return false;
  }
  const durationSeconds = definition?.summary.durationSeconds ?? 0;
  return (
    durationSeconds >= 12_000 &&
    /(?:^|\s)(?:200|300|400|500|600|800|1000|1200|1500|1600|2000|3000|5000)m\b/i.test(
      edit.workout.workoutText,
    )
  );
}

export const PREVIEW_WARNING_CODES = new Set<string>([
  'SAME_DAY',
  'UNPAIRED_ACTIVITY',
  'LOSS_REVIEW_REQUIRED',
  'COMPETITION',
  'CHECK_IN_APP',
  'REST',
  'SICK',
  'INJURED',
  'VACATION',
]);

function normalizePreviewDelivery(
  delivery?: PreviewInput['delivery'],
): NonNullable<PreviewInput['delivery']> {
  if (!delivery || delivery.mode === 'local') {
    return { mode: 'local' };
  }
  return delivery;
}

function nextStep(
  blockers: Set<string>,
  warnings: Set<string>,
  limitations: readonly string[] = [],
) {
  if (blockers.has('WORKOUT_READ_ONLY_ORIGIN')) {
    return 'External AI can only edit, move, delete, or deliver workouts it created (origin=EXTERNAL_AI). Trainingload.ai and third-party workouts are read-only.';
  }
  if (blockers.has('SELECT_WORKOUT') || blockers.has('AMBIGUOUS_WORKOUT')) {
    return 'Choose one candidate by itemId and revision.';
  }
  if (
    ['CHOOSE_TARGET', 'AMBIGUOUS_TARGET', 'TARGET_NOT_FOUND'].some((code) =>
      blockers.has(code),
    )
  ) {
    return 'Choose exact connection IDs. Do not assume a provider or send to a subset.';
  }
  if (limitations.includes('CHECK_DURATION_UNITS_M_IS_MINUTES')) {
    return 'Verify workout DSL units: m means minutes (e.g. 800m = 800 minutes); use meters (e.g. 800meters) or km for distance. No changes or deliveries were made.';
  }
  if (blockers.size > 0) {
    return 'Resolve the listed blockers before calling apply_calendar_change. No changes or deliveries were made.';
  }
  if (warnings.has('SAME_DAY')) {
    return 'Another workout is already scheduled on that date (see neighbors). Show the planned workout, existing same-day workout(s), and any warnings in chat, then confirm with the athlete before calling apply_calendar_change with explicit delivery ({ mode: "local" } or { mode: "only", targets: [...] }). No changes or deliveries were made.';
  }
  return 'Show this preview and any warnings in chat and confirm with the athlete before calling apply_calendar_change with explicit delivery ({ mode: "local" } or { mode: "only", targets: [...] }). No changes or deliveries were made.';
}

function needsDynamicZoneResolution(
  target: EnduranceWorkoutStepTarget | null | undefined,
): target is EnduranceWorkoutStepTarget & { zoneIndex: number } {
  if (
    !target ||
    !Number.isInteger(target.zoneIndex) ||
    Number(target.zoneIndex) <= 0
  ) {
    return false;
  }
  const unit = target.unit?.trim().toLowerCase() ?? '';
  if (target.kind === 'HEART_RATE_ZONE') {
    return unit !== 'bpm' || (target.value == null && target.valueHigh == null);
  }
  if (target.kind === 'POWER_ZONE') {
    return (
      !['w', 'watts'].includes(unit) ||
      (target.value == null && target.valueHigh == null)
    );
  }
  if (target.kind === 'SPEED') {
    return target.value == null && target.valueHigh == null;
  }
  return false;
}

function hasUnresolvedDynamicZones(structure: EnduranceWorkoutIrV1): boolean {
  const checkSteps = (steps: EnduranceWorkRestStep[]) =>
    steps.some(
      (step) =>
        needsDynamicZoneResolution(step.primaryTargetMeta) ||
        needsDynamicZoneResolution(step.secondaryTarget),
    );
  const checkBlocks = (blocks: EndurancePlanBlock[]): boolean =>
    blocks.some((block) =>
      block.type === 'repeat'
        ? block.children.some((child) => checkSteps(child.steps))
        : checkSteps(block.steps),
    );
  return checkBlocks(structure.blocks);
}

function resolveDynamicTargetFromZones(
  target: EnduranceWorkoutStepTarget | null | undefined,
  sportType: string,
  groups: ResolvedZoneGroup[],
): EnduranceWorkoutStepTarget | null | undefined {
  if (!needsDynamicZoneResolution(target)) return target;
  const zoneType =
    target.kind === 'HEART_RATE_ZONE'
      ? 'HEART_RATE'
      : target.kind === 'POWER_ZONE'
        ? 'POWER'
        : 'PACE';
  const group = groups.find((candidate) => candidate.zoneType === zoneType);
  if (!group?.zones.length) return target;
  const level =
    group.zones.find((candidate) => candidate.order === target.zoneIndex) ??
    group.zones[target.zoneIndex - 1];
  if (!level) return target;

  const positive = (value: number | null | undefined): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) && value > 0
      ? value
      : undefined;
  const nonNegative = (value: number | null | undefined): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0
      ? value
      : undefined;

  if (zoneType === 'HEART_RATE') {
    const low = nonNegative(level.min);
    const high = positive(level.max);
    if (low == null && high == null) return target;
    return {
      ...target,
      value: low,
      valueHigh: high,
      unit: 'bpm',
      zoneLabel: level.name ?? target.zoneLabel,
      zoneSystem: group.benchmark ?? target.zoneSystem,
      resolutionMode: 'DYNAMIC_ZONE',
    };
  }

  if (zoneType === 'POWER') {
    const low = nonNegative(level.min);
    const high = positive(level.max);
    if (low == null && high == null) return target;
    return {
      ...target,
      value: low,
      valueHigh: high,
      unit: 'W',
      zoneLabel: level.name ?? target.zoneLabel,
      zoneSystem: group.benchmark ?? target.zoneSystem,
      resolutionMode: 'DYNAMIC_ZONE',
    };
  }

  const minSecPerMeter = positive(level.min);
  const maxSecPerMeter = positive(level.max);
  if (minSecPerMeter == null && maxSecPerMeter == null) return target;

  if (sportType === 'CYCLING') {
    const toKmh = (secPerMeter: number | undefined) =>
      secPerMeter != null
        ? Math.round((3.6 / secPerMeter) * 1_000_000) / 1_000_000
        : undefined;
    const slower = toKmh(maxSecPerMeter);
    const faster = toKmh(minSecPerMeter);
    const [low, high] =
      slower != null && faster != null && slower > faster
        ? [faster, slower]
        : [slower, faster];
    return {
      ...target,
      value: low,
      valueHigh: high,
      unit: 'km/h',
      zoneLabel: level.name ?? target.zoneLabel,
      zoneSystem: group.benchmark ?? target.zoneSystem,
      resolutionMode: 'DYNAMIC_ZONE',
    };
  }

  const scale = sportType === 'SWIM' ? 100 : 1000;
  const project = (secPerMeter: number | undefined) =>
    secPerMeter != null
      ? Math.round(secPerMeter * scale * 1_000_000) / 1_000_000
      : undefined;
  return {
    ...target,
    value: project(minSecPerMeter),
    valueHigh: project(maxSecPerMeter),
    unit: sportType === 'SWIM' ? 'sec/100m' : 'sec/km',
    zoneLabel: level.name ?? target.zoneLabel,
    zoneSystem: group.benchmark ?? target.zoneSystem,
    resolutionMode: 'DYNAMIC_ZONE',
  };
}

function expandEnduranceDynamicZones(
  structure: EnduranceWorkoutIrV1,
  sportType: string,
  groups: ResolvedZoneGroup[],
): EnduranceWorkoutIrV1 {
  const expandWorkRestBlock = (
    block: EnduranceWorkRestBlock,
  ): EnduranceWorkRestBlock => ({
    ...block,
    steps: block.steps.map((step) => ({
      ...step,
      ...(step.primaryTargetMeta
        ? {
            primaryTargetMeta: resolveDynamicTargetFromZones(
              step.primaryTargetMeta,
              sportType,
              groups,
            ),
          }
        : {}),
      ...(step.secondaryTarget
        ? {
            secondaryTarget: resolveDynamicTargetFromZones(
              step.secondaryTarget,
              sportType,
              groups,
            ),
          }
        : {}),
    })),
  });
  return {
    ...structure,
    blocks: structure.blocks.map((block) =>
      block.type === 'repeat'
        ? {
            ...block,
            children: block.children.map(expandWorkRestBlock),
          }
        : expandWorkRestBlock(block),
    ),
  };
}

@Injectable()
export class WorkoutPreviewService {
  constructor(
    private readonly db: PrismaService,
    private readonly plans: PlanQueryService,
    private readonly definitions: WorkoutDefinitionService,
    private readonly snapshots: PlanDeliveryReadService,
    private readonly conversion: PreviewConversion,
    private readonly config: ConfigService,
    @Optional()
    @Inject(WORKOUT_CONVERSION_EXTRA_COMPILERS)
    private readonly extraCompilers?: WorkoutConversionExtraCompilersPort,
    @Optional()
    @Inject(DELIVERY_KILL_SWITCH_PORT)
    private readonly killSwitch?: DeliveryKillSwitchPort,
  ) {}

  private resolve(edit: InputEdit) {
    if (!('workout' in edit)) return null;
    const { sportType, workoutText } = edit.workout;
    try {
      return this.definitions.resolve(
        {
          kind: sportType === 'STRENGTH' ? 'STRENGTH' : 'ENDURANCE',
          version: 1,
          source: 'TEXT',
          text: workoutText,
        },
        { sportType },
      );
    } catch {
      return null;
    }
  }

  private async prescription(
    tx: Prisma.TransactionClient,
    userId: string,
    { before, after, index }: Calendar['edits'][number],
    edit: InputEdit,
    definition: Definition | null,
    asOf: Date,
  ): Promise<PlanDeliverySnapshot | null> {
    if (!after) return null;
    if (definition && 'workout' in edit) {
      const options = edit.workout.options;
      let structure = definition.structure;
      if (
        structure.kind === 'ENDURANCE' &&
        hasUnresolvedDynamicZones(structure) &&
        ['RUN', 'CYCLING', 'SWIM'].includes(after.sportType)
      ) {
        const groups = await resolveEffectiveZonesForSport(
          tx,
          userId,
          after.sportType as SportType,
          asOf,
        );
        structure = expandEnduranceDynamicZones(
          structure,
          after.sportType,
          groups,
        );
      }
      return {
        id: before?.id ?? 'preview:' + index,
        revision: before?.revision ?? 1,
        status: 'PLANNED',
        name: after.name,
        description: '',
        sportType: after.sportType,
        sportDefinitionCode: null,
        scheduledDate: after.date,
        poolLength: options?.poolLength,
        poolLengthUnit: options?.poolLengthUnit,
        structure,
        text: definition.text,
        checksum: createHash('sha256')
          .update(JSON.stringify(structure))
          .digest('hex'),
      };
    }
    if (edit.type === 'move' && before) {
      try {
        const saved = await this.snapshots.snapshot(userId, before.id, tx);
        if (saved?.revision === before.revision) {
          return { ...saved, scheduledDate: after.date };
        }
      } catch {
        /* Never substitute raw text when the stored prescription cannot be resolved. */
      }
    }
    return null;
  }

  read(context: Context, input: PreviewInput) {
    return evidencePage('preview_workouts', context, input, (asOf) =>
      this.db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SET TRANSACTION READ ONLY`;
          const evaluated = await this.evaluate(tx, context, input, asOf);
          return {
            timezone: evaluated.timezone,
            today: evaluated.today,
            baseline: evaluated.baseline,
            delivery: evaluated.delivery,
            limitations: evaluated.limitations,
            calendarValid: evaluated.calendarValid,
            canSubmit: evaluated.canSubmit,
            blockers: evaluated.blockers,
            warnings: evaluated.warnings,
            items: evaluated.items,
            nextStep: evaluated.nextStep,
          };
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    );
  }

  async evaluate(
    tx: Prisma.TransactionClient,
    context: Context,
    input: {
      edits: PreviewInput['edits'];
      delivery?: PreviewInput['delivery'];
      baseline?: string;
    },
    asOf: Date,
    options?: {
      enforceDeliveryPolicyUnverified?: boolean;
      includeDeliveryFactsWithoutProfileScope?: boolean;
      markerEdits?: Array<{
        date: string;
        expectedType: CalendarDayMarkerType | null;
        nextType: CalendarDayMarkerType | null;
      }>;
    },
  ) {
    const { userId, scopes } = context;
    const access = readPermissions(scopes);
    const definitions = input.edits.map((edit) => this.resolve(edit));
    const { timezone, today, planId, edits, weeklyLoad, markerResults } =
      await this.plans.previewCalendar(
        userId,
        {
          asOf,
          markers: access.memory,
          competitions: scopes.includes('competition:read'),
          activities: access.activity,
          edits: input.edits.map((edit, i) =>
            calendarEdit(edit, definitions[i]),
          ),
          markerEdits: options?.markerEdits,
          actorOrigin: 'EXTERNAL_AI',
        },
        tx,
      );
    const effectiveDelivery = normalizePreviewDelivery(input.delivery);
    const loadFacts =
      (access.delivery || options?.includeDeliveryFactsWithoutProfileScope) &&
      (edits.some((e) => e.after) || effectiveDelivery.mode === 'only');
    const facts = loadFacts
      ? await deliveryFacts(
          tx,
          userId,
          edits.flatMap((e) => (e.before ? [e.before.id] : [])),
          this.config,
          {
            extraCompilers: this.extraCompilers,
            killSwitch: this.killSwitch,
          },
        )
      : null;
    const items: PreviewItem[] = [];
    const delivery = effectiveDelivery.mode;
    const limitations = ['EXTERNAL_CALENDAR_NOT_VERIFIED'];
    if (!access.activity) {
      limitations.push('UNPAIRED_ACTIVITIES_NOT_CHECKED');
    }
    if (!access.delivery) {
      limitations.push('PLATFORM_DETAILS_REQUIRE_PROFILE_READ');
    }
    if (effectiveDelivery.mode === 'only') {
      limitations.push('STATIC_CONVERSION_ONLY');
    }
    if (
      input.edits.some((edit, i) =>
        hasSuspiciousMinuteDistanceUnit(edit, definitions[i] ?? null),
      )
    ) {
      limitations.push('CHECK_DURATION_UNITS_M_IS_MINUTES');
    }
    const blockers = new Set<string>();
    const warnings = new Set<string>();
    let allCalendarValid = true;
    for (const {
      index,
      before,
      after,
      candidates,
      neighbors,
      unpairedActivityIds,
      blockers: calendar,
    } of edits) {
      const edit = input.edits[index];
      const definition = definitions[index];
      if ('workout' in edit && !definition) {
        calendar.push('INVALID_WORKOUT');
      }
      const hardCalendarBlockers = calendar.filter(
        (code) => !PREVIEW_WARNING_CODES.has(code),
      );
      const editBlockers = new Set<string>(hardCalendarBlockers);
      const editWarnings = new Set<string>(
        calendar.filter((code) => PREVIEW_WARNING_CODES.has(code)),
      );
      const details: PreviewItem[] = [];
      if (
        effectiveDelivery.mode === 'only' &&
        !effectiveDelivery.targets?.length
      ) {
        editBlockers.add('CHOOSE_TARGET');
      }
      for (const w of candidates) {
        details.push({ section: 'candidate', index, workout: course(w) });
      }
      for (const w of neighbors) {
        details.push({ section: 'neighbor', index, workout: course(w) });
      }
      for (const hash of unpairedActivityIds) {
        details.push({
          section: 'unpaired',
          index,
          ...activityLink(hash),
        });
      }
      if (facts && after) {
        const decision = facts.forEdit(before?.id, effectiveDelivery);
        for (const reason of decision.reasons) {
          if (PREVIEW_WARNING_CODES.has(reason)) editWarnings.add(reason);
          else editBlockers.add(reason);
        }
        const hasSelection = decision.platforms.some((t) => t.selected);
        const snapshot = hasSelection
          ? await this.prescription(
              tx,
              userId,
              edits[index],
              edit,
              definition,
              asOf,
            )
          : null;
        if (!snapshot && hasSelection) {
          editBlockers.add('PRESCRIPTION_UNAVAILABLE');
        }
        for (const platform of decision.platforms) {
          const targetId = platform.targetId;
          let compatibility: string | null = null;
          if (platform.selected && snapshot) {
            const result = await this.conversion.assess(
              platform.provider,
              snapshot,
              facts.unitSystem,
            );
            compatibility = result.status;
            if (result.status !== 'LOSSLESS') {
              platform.blockers.push(
                result.status === 'UNSUPPORTED'
                  ? 'UNSUPPORTED_WORKOUT'
                  : 'LOSS_REVIEW_REQUIRED',
              );
            }
            for (const diff of result.differences) {
              details.push({
                section: 'difference',
                index,
                targetId,
                ...diff,
              });
            }
          }
          details.push({
            section: 'platform',
            index,
            ...platform,
            compatibility,
          });
          for (const reason of platform.blockers) {
            if (PREVIEW_WARNING_CODES.has(reason)) editWarnings.add(reason);
            else editBlockers.add(reason);
          }
        }
      }
      const editCalendarValid = hardCalendarBlockers.length === 0;
      if (!editCalendarValid) allCalendarValid = false;
      items.push({
        section: 'edit',
        index,
        type: edit.type,
        ...(edit.type === 'add'
          ? { clientWorkoutKey: edit.clientWorkoutKey }
          : {}),
        before: before ? course(before) : null,
        after,
        calendarValid: editCalendarValid,
        canSubmit: editBlockers.size === 0,
        blockers: [...editBlockers],
        warnings: [...editWarnings],
      });
      items.push(...details);
      for (const reason of editBlockers) blockers.add(reason);
      for (const warning of editWarnings) warnings.add(warning);
    }
    const baseline = createHash('sha256')
      .update(
        JSON.stringify([
          userId,
          [...scopes].sort(),
          input.edits,
          effectiveDelivery,
          today,
          timezone,
          facts?.binding,
          items,
        ]),
      )
      .digest('hex');
    const previewWorkoutsBaseline = createHash('sha256')
      .update(
        JSON.stringify([
          userId,
          [...scopes].sort(),
          input.edits,
          effectiveDelivery,
          today,
          timezone,
          access.delivery ? facts?.binding : undefined,
          access.delivery
            ? items
            : items.filter(
                (item) =>
                  item.section !== 'platform' && item.section !== 'difference',
              ),
        ]),
      )
      .digest('hex');
    if (input.baseline && input.baseline !== baseline) {
      blockers.add('STALE_PREVIEW');
    }
    return {
      timezone,
      today,
      planId,
      baseline,
      previewWorkoutsBaseline,
      delivery,
      limitations,
      calendarValid: allCalendarValid,
      canSubmit: blockers.size === 0,
      blockers: [...blockers],
      warnings: [...warnings],
      items,
      weeklyLoad,
      markerResults,
      facts,
      definitions,
      rawEdits: edits,
      nextStep: nextStep(blockers, warnings, limitations),
    };
  }
}
