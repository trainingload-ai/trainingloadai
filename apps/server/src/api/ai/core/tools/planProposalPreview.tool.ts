import { readPlanScheduleIssues } from '@/api/plan/application/plan-schedule-error';
import type {
  PlanProposalPreviewRequest,
  PlanProposalPreviewResult,
} from '@shared/plan-proposal';
import { UnprocessableEntityException } from '@nestjs/common';
import { asRecord } from '../ai-common.util';
import { isCalendarDate } from '@shared/plan-calendar';
import { planQualityContractSchema } from '@shared/plan-quality';
import {
  calendarMonthEnd,
  hasRollingWeekTargets,
  conflictingRollingMonthTargets,
  parseRollingStartSettings,
} from '@shared/rolling-plan';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';

const targetRangeProperties = {
  min: { type: 'number', minimum: 0 },
  max: { type: 'number', minimum: 0 },
};
const nullableTargetRange = {
  anyOf: [
    { type: 'null' },
    {
      type: 'object',
      properties: targetRangeProperties,
      required: ['min', 'max'],
      additionalProperties: false,
    },
  ],
};
const rollingRanges = {
  loadRange: {
    anyOf: [
      { type: 'null' },
      {
        type: 'object',
        properties: {
          unit: { type: 'string', const: 'NORMALIZED_LOAD' },
          ...targetRangeProperties,
        },
        required: ['unit', 'min', 'max'],
        additionalProperties: false,
      },
    ],
  },
  durationMinutesRange: nullableTargetRange,
};

export const planProposalPreviewTool: AiToolDef<
  PlanProposalPreviewRequest,
  PlanProposalPreviewResult
> = buildAiTool({
  name: 'plan.proposal_preview',
  aliases: ['plan_proposal_preview', 'plan.adapt_preview'],
  description:
    'Create a server-validated, immutable preview for starting the same saved draft, adapting an existing plan or replacing it from a future effective date. Only TRAININGLOADAI-origin workouts may be adapted or scheduled (EXTERNAL_AI and THIRD_PARTY workouts are read-only for the built-in coach). This does not modify the plan. Use the returned decisionType and decisionPayload with coach_decision_draft, then wait for explicit user confirmation before coach_decision_apply.',
  cost: 'high',
  searchHint:
    'adapt replace supersede plan workout prescription zone preview confirmation',
  applicableSkills: [
    'plan-followup',
    'plan-start',
    'plan-cycle-review',
    'plan-day-review',
    'plan-week-review',
    'workout-management',
  ],
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  maxResultChars: 20_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['mode'],
    properties: {
      mode: {
        type: 'string',
        enum: ['ADAPT', 'SUPERSEDE', 'START', 'SCHEDULE'],
      },
      planId: {
        type: 'string',
        description: 'Source plan id for ADAPT, START or SCHEDULE.',
      },
      calendarAdjustment: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'baseVersionId'],
        properties: {
          id: { type: 'string' },
          baseVersionId: { type: 'string' },
        },
        description:
          'SCHEDULE only. Use when the athlete asks to revise a specific saved adjustment. Read pendingCalendarAdjustments first, use the exact current version, and include only the requested delta.',
      },
      range: {
        type: 'object',
        additionalProperties: false,
        properties: {
          from: {
            type: 'string',
            description: 'SCHEDULE inclusive effective date YYYY-MM-DD',
          },
          to: {
            type: 'string',
            description: 'SCHEDULE inclusive last date YYYY-MM-DD',
          },
        },
        required: ['from', 'to'],
      },
      startDate: {
        type: 'string',
        description:
          'START date, strict YYYY-MM-DD; must match the selected date of this bound start conversation.',
      },
      preserveUnmentioned: {
        type: 'boolean',
        description:
          'START/SCHEDULE: true explicitly preserves every source workout not listed in changes/deletions. Server expands all identities/revisions and shows full scope; never infer deletion from omission.',
      },
      changes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['sourceWorkoutId', 'expectedRevision', 'workout'],
          properties: {
            sourceWorkoutId: { type: 'string' },
            expectedRevision: { type: 'integer' },
            workout: {
              type: 'object',
              description:
                'Complete workout draft: weekIndex, dayIndex, sessionIndex, sportType, name, notes, text or definition (ENDURANCE/STRENGTH/FREEFORM), and optional plannedSessionRpe (1–10). Preserve original definition when only moving.',
              properties: {
                plannedSessionRpe: { type: 'number', minimum: 1, maximum: 10 },
              },
            },
          },
        },
      },
      additions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['candidateKey', 'workout'],
          properties: {
            candidateKey: { type: 'string' },
            workout: {
              type: 'object',
              properties: {
                plannedSessionRpe: { type: 'number', minimum: 1, maximum: 10 },
              },
            },
          },
        },
      },
      deletions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['sourceWorkoutId', 'expectedRevision'],
          properties: {
            sourceWorkoutId: { type: 'string' },
            expectedRevision: { type: 'integer' },
          },
        },
      },
      preserved: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['sourceWorkoutId', 'expectedRevision'],
          properties: {
            sourceWorkoutId: { type: 'string' },
            expectedRevision: { type: 'integer' },
          },
        },
      },
      scheduleConstraints: {
        type: 'object',
        description:
          'Versioned schedule constraints: version=1, revision, calendarTimeZone, fixedRestWeekdays (ISO 1..7), unavailableDates, availableDateOverrides, effectiveFrom/effectiveUntil, confirmation:{source:USER,reference}. SUPERSEDE inherits the source rules unless a replacement is explicitly agreed with the athlete. Reference is audit only; actual authorization comes from card confirmation.',
      },
      qualityContract: {
        ...planQualityContractSchema,
        description:
          'SUPERSEDE only. Provide only quality contract fields explicitly changed by the athlete.',
      },
      rolling: {
        type: 'object',
        additionalProperties: false,
        description:
          'ROLLING START only: confirmed automatic management policy and first one/two calendar month directions. First week covers startDate through ISO Sunday. Null targets mean unknown, not zero.',
        properties: {
          policy: {
            type: 'object',
            additionalProperties: false,
            properties: {
              goal: { type: 'string' },
              sportTypes: { type: 'array', items: { type: 'string' } },
              autoPlanMonths: { type: 'boolean', const: true },
              autoGenerateWeeks: { type: 'boolean', const: true },
              autoAdjustFuture: { type: 'boolean', const: true },
            },
            required: [
              'goal',
              'sportTypes',
              'autoPlanMonths',
              'autoGenerateWeeks',
              'autoAdjustFuture',
            ],
          },
          monthStrategies: {
            type: 'array',
            minItems: 1,
            maxItems: 2,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                monthStart: { type: 'string' },
                objective: { type: 'string' },
                ...rollingRanges,
                runningDistanceKmRange: nullableTargetRange,
                weekFocus: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      weekStart: { type: 'string' },
                      focus: { type: 'string' },
                      ...rollingRanges,
                    },
                    required: [
                      'weekStart',
                      'focus',
                      'loadRange',
                      'durationMinutesRange',
                    ],
                    additionalProperties: false,
                  },
                },
              },
              required: [
                'monthStart',
                'objective',
                'loadRange',
                'durationMinutesRange',
                'weekFocus',
              ],
            },
          },
        },
        required: ['policy', 'monthStrategies'],
      },
      qualityContractTransition: {
        type: 'object',
        additionalProperties: false,
        required: ['mode'],
        properties: {
          mode: { type: 'string', enum: ['INHERIT', 'REPLACE_ALLOWED_DAYS'] },
          allowedDays: {
            type: ['array', 'null'],
            items: { type: 'integer', minimum: 1, maximum: 7 },
          },
          maxDailyMinutes: {
            type: 'number',
            exclusiveMinimum: 0,
            maximum: 1440,
          },
          maxTrainingDaysPerWeek: { type: 'integer', minimum: 1, maximum: 7 },
        },
        description:
          'Inherit existing limits by default. Use REPLACE_ALLOWED_DAYS only for an explicitly settled relative-day rule. Optional maxDailyMinutes/maxTrainingDaysPerWeek replace only availability budgets explicitly requested by the athlete, alongside a new scheduleConstraints revision and the actual card confirmation. Other sport/phase requirements cannot be replaced.',
      },
      scope: {
        type: 'string',
        enum: ['WORKOUT', 'PLAN_REMAINING'],
      },
      assessmentGroups: {
        type: 'array',
        description:
          'Coach assessments grouped by equivalent workout intent. PLAN_REMAINING must cover every mutable remaining workout exactly once.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'workoutIds',
            'disposition',
            'intent',
            'targetDimension',
            'rationale',
            'evidenceRefs',
          ],
          properties: {
            workoutIds: { type: 'array', items: { type: 'string' } },
            disposition: { type: 'string', enum: ['APPLY', 'PRESERVE'] },
            intent: {
              type: 'object',
              additionalProperties: false,
              required: ['family'],
              properties: {
                family: {
                  type: 'string',
                  enum: [
                    'RECOVERY',
                    'EASY',
                    'ENDURANCE',
                    'STEADY',
                    'TEMPO',
                    'THRESHOLD',
                    'VO2MAX',
                    'ANAEROBIC',
                    'SPRINT',
                    'RACE_PACE',
                    'TECHNIQUE',
                    'OTHER',
                  ],
                },
                purpose: { type: 'string' },
                source: {
                  type: 'string',
                  enum: ['PLAN_BUILDER', 'AI_COACH', 'TEMPLATE', 'USER'],
                },
              },
            },
            targetDimension: {
              type: 'string',
              enum: ['PACE', 'HEART_RATE', 'POWER'],
            },
            zoneIndex: { type: 'number' },
            fixedTarget: {
              type: 'object',
              additionalProperties: false,
              required: ['low', 'unit', 'source', 'protocolSpecific'],
              properties: {
                low: { type: 'number' },
                high: { type: 'number' },
                unit: {
                  type: 'string',
                  enum: ['SECONDS', 'KMH', 'BPM', 'WATTS'],
                },
                source: { type: 'string' },
                protocolSpecific: { type: 'boolean' },
              },
            },
            auxiliaryRpe: {
              type: 'object',
              additionalProperties: false,
              required: ['low'],
              properties: {
                low: { type: 'number' },
                high: { type: 'number' },
              },
            },
            rationale: { type: 'string' },
            evidenceRefs: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['type', 'label'],
                properties: {
                  type: { type: 'string' },
                  label: { type: 'string' },
                  value: {},
                },
              },
            },
          },
        },
      },
      sourcePlanId: {
        type: 'string',
        description: 'Source plan id for SUPERSEDE.',
      },
      effectiveFrom: { type: 'string', description: 'YYYY-MM-DD.' },
      rationale: { type: 'string' },
      evidenceRefs: {
        type: 'array',
        description:
          'Athlete-facing facts used for the coaching judgment. Describe missing data explicitly instead of leaving this empty.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['type', 'label'],
          properties: {
            type: { type: 'string' },
            label: { type: 'string' },
            value: {},
          },
        },
      },
      plan: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'periodWeeks', 'workouts'],
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          goal: { type: 'string' },
          periodWeeks: { type: 'number' },
          workouts: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['weekIndex', 'dayIndex', 'sportType', 'text'],
              properties: {
                weekIndex: { type: 'number' },
                dayIndex: { type: 'number' },
                sessionIndex: { type: 'number' },
                sportType: {
                  type: 'string',
                  enum: ['RUN', 'CYCLING', 'SWIM'],
                },
                sportDefinitionCode: { type: 'string' },
                name: { type: 'string' },
                notes: { type: 'string' },
                text: { type: 'string' },
                plannedSessionRpe: { type: 'number' },
              },
            },
          },
        },
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  validateInput: (ctx, input) => {
    if (ctx.calendarScheduleOnly && input?.mode !== 'SCHEDULE')
      return aiToolError(
        'Calendar moves require a SCHEDULE proposal',
        'INVALID_INPUT',
      );
    if (!ctx.coachBranching) {
      return aiToolError('Plan proposal previews are unavailable', 'FORBIDDEN');
    }
    if (
      input?.mode !== 'ADAPT' &&
      input?.mode !== 'SUPERSEDE' &&
      input?.mode !== 'START' &&
      input?.mode !== 'SCHEDULE'
    ) {
      return aiToolError(
        'mode must be ADAPT, SUPERSEDE, START or SCHEDULE',
        'INVALID_INPUT',
      );
    }
    if (
      input.mode === 'ADAPT' &&
      (!input.planId ||
        !['WORKOUT', 'PLAN_REMAINING'].includes(input.scope) ||
        !Array.isArray(input.assessmentGroups) ||
        !input.assessmentGroups.length)
    ) {
      return aiToolError(
        'ADAPT requires planId, scope, and assessmentGroups',
        'INVALID_INPUT',
      );
    }
    if (
      input.mode === 'SUPERSEDE' &&
      (!input.sourcePlanId ||
        !input.effectiveFrom ||
        !input.rationale?.trim() ||
        !Array.isArray(input.evidenceRefs) ||
        !input.evidenceRefs.length ||
        !input.plan)
    ) {
      return aiToolError(
        'SUPERSEDE requires sourcePlanId, effectiveFrom, rationale, evidenceRefs, and plan',
        'INVALID_INPUT',
      );
    }
    if (
      (input.mode === 'START' || input.mode === 'SCHEDULE') &&
      (!ctx.sid ||
        (input.mode === 'START' && !ctx.branchId) ||
        !ctx.currentUserMessageId ||
        !input.planId ||
        (input.mode === 'START'
          ? !/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)
          : !ctx.calendarScheduleOnly &&
            (!input.range?.from || !input.range?.to)) ||
        !input.rationale?.trim() ||
        !Array.isArray(input.evidenceRefs) ||
        input.evidenceRefs.length === 0)
    )
      return aiToolError(
        'START/SCHEDULE requires a current durable conversation, planId, selected startDate or explicit range, rationale and evidenceRefs',
        'INVALID_INPUT',
      );
    if (input.mode === 'START' || input.mode === 'SCHEDULE') {
      const affected = [
        ...(Array.isArray(input.changes) ? input.changes : []),
        ...(Array.isArray(input.additions) ? input.additions : []),
      ];
      if (
        affected.some((item) => {
          const rpe = item?.workout?.plannedSessionRpe;
          return (
            rpe !== undefined &&
            (typeof rpe !== 'number' ||
              !Number.isFinite(rpe) ||
              rpe < 1 ||
              rpe > 10)
          );
        })
      )
        return aiToolError(
          'Candidate plannedSessionRpe must be a number from 1 to 10 when supplied',
          'INVALID_INPUT',
        );
    }
    if (
      input.mode === 'START' &&
      input.rolling &&
      isCalendarDate(input.startDate)
    ) {
      try {
        const settings = parseRollingStartSettings(
          input.rolling,
          input.startDate,
        );
        for (const strategy of settings.monthStrategies) {
          const from =
            input.startDate > strategy.monthStart
              ? input.startDate
              : strategy.monthStart;
          if (
            !hasRollingWeekTargets(
              strategy,
              from,
              calendarMonthEnd(strategy.monthStart),
            )
          ) {
            return aiToolError(
              'Each remaining ISO week in every included month needs a focus and explicit load and duration ranges. Use null for unknown ranges.',
              'ROLLING_WEEK_TARGETS_REQUIRED',
            );
          }
          const conflicts = conflictingRollingMonthTargets(strategy);
          if (conflicts.length)
            return aiToolError(
              `The week segments in ${strategy.monthStart} cannot reach the monthly range for ${conflicts.join(', ')}. Revise the monthly and weekly goals together.`,
              'ROLLING_MONTH_TARGET_CONFLICT',
            );
        }
      } catch (error) {
        return aiToolError(
          error instanceof Error
            ? error.message
            : 'Invalid rolling start settings',
          'INVALID_INPUT',
        );
      }
    }
    return { ok: true };
  },
  summarizeForModel: ({ ctx, output }) => ({
    kind: output.kind,
    previewId: output.previewId,
    mode: output.mode,
    expiresAt: output.expiresAt,
    decisionType: output.decisionType,
    ...(output.mode === 'START'
      ? (() => {
          const allTrainingDates = [
            ...new Set(
              output.presentation.rows
                .map((row) => row.scheduledDate)
                .filter(isCalendarDate),
            ),
          ].sort();
          const firstTrainingDates = allTrainingDates.slice(0, 3);
          return {
            startDate: output.presentation.startDate,
            firstTrainingDates,
            firstTrainingDatesTotalCount: allTrainingDates.length,
            firstTrainingDatesTruncated:
              allTrainingDates.length > firstTrainingDates.length,
          };
        })()
      : {}),
    decisionPayload:
      output.mode === 'START' || output.mode === 'SCHEDULE'
        ? {
            planId: output.decisionPayload.planId,
            previewId: output.previewId,
            calendarAdjustmentId: output.decisionPayload.calendarAdjustmentId,
          }
        : output.decisionPayload,
    ...(output.mode === 'START' || output.mode === 'SCHEDULE'
      ? {
          completeCandidateRenderedByServer: true,
          counts: output.presentation.counts,
          scheduleRulePeriods: output.presentation.scheduleRulePeriods?.slice(
            0,
            40,
          ),
          scheduleRuleCoverage: {
            total: output.presentation.scheduleRulePeriods?.length ?? 0,
            returned: Math.min(
              40,
              output.presentation.scheduleRulePeriods?.length ?? 0,
            ),
            hasMore:
              (output.presentation.scheduleRulePeriods?.length ?? 0) > 40,
            truncated:
              (output.presentation.scheduleRulePeriods?.length ?? 0) > 40,
          },
          relatedCalendarConflicts:
            output.presentation.relatedCalendarConflicts,
          warnings: output.presentation.warnings,
          ...(ctx.calendarScheduleOnly
            ? (() => {
                const allChangedRows = output.presentation.rows.filter(
                  (row) => row.changeKind && row.changeKind !== 'PRESERVED',
                );
                const slicedChangedRows = allChangedRows.slice(0, 12);
                return {
                  changedRowsTotalCount: allChangedRows.length,
                  changedRowsReturnedCount: slicedChangedRows.length,
                  changedRowsTruncated:
                    allChangedRows.length > slicedChangedRows.length,
                  changedRows: slicedChangedRows.map((row) => ({
                    changeKind: row.changeKind,
                    name: row.name,
                    from: row.beforeScheduledDate,
                    to: row.scheduledDate,
                    before: row.before,
                    after: row.after,
                  })),
                };
              })()
            : {}),
        }
      : {}),
  }),
  execute: async (ctx, input) => {
    const userId = ctx.session?.user?.id;
    if (
      (input.mode === 'START' || input.mode === 'SCHEDULE') &&
      !ctx.currentUserMessageId
    )
      throw new Error(
        'Calendar proposals require the current durable user turn',
      );
    if (!userId || !ctx.coachBranching) {
      throw new Error('plan.proposal_preview requires a signed-in user');
    }
    if (
      input.mode === 'SCHEDULE' &&
      (ctx.calendarPreviewFailures?.get(input.planId) ?? 0) >= 2
    )
      throw new Error(
        'CALENDAR_REPAIR_REQUIRED: The schedule repeated the same validation failure. Stop regenerating previews. Use plan.calendar_edit to select the complete scope, retain the working draft and explain any remaining issue.',
      );
    try {
      return await ctx.coachBranching.createPlanProposalPreview({
        userId,
        request: input,
        binding:
          ctx.sid && (ctx.branchId || input.mode === 'SCHEDULE')
            ? {
                sid: ctx.sid,
                branchId: ctx.branchId ?? '',
                userMessageId: ctx.currentUserMessageId,
              }
            : undefined,
      });
    } catch (error) {
      if (
        input.mode === 'SCHEDULE' &&
        error instanceof UnprocessableEntityException &&
        readPlanScheduleIssues(error.getResponse())
      )
        ctx.calendarPreviewFailures?.set(
          input.planId,
          (ctx.calendarPreviewFailures.get(input.planId) ?? 0) + 1,
        );
      if (
        input.mode === 'START' &&
        error instanceof UnprocessableEntityException
      ) {
        const conflicts = readPlanScheduleIssues(error.getResponse());
        if (conflicts) {
          const issues = conflicts.slice(0, 8).map((value) => {
            const issue = asRecord(value);
            return isCalendarDate(issue?.date)
              ? `${issue.code} on ${issue.date}`
              : issue?.code;
          });
          throw new Error(
            `PLAN_SCHEDULE_INVALID (${conflicts.length}): ${issues.join(', ')}. Recalculate workout positions from the selected date and retry with the existing schedule rules.`,
          );
        }
      }
      throw error;
    }
  },
});
