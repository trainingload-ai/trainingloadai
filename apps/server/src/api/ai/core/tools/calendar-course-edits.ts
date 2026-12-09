import { WORKOUT_DSL_CONTRACT_LINES } from '../prompt-contracts/workout-generation.contract';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import { CalendarEditDto } from '@/api/plan/dto/apply-calendar-edits.dto';
import { PLAN_SPORT_TYPES } from '@/api/plan/plan.constants';
import type { PlanCalendarEdit } from '@shared/plan-proposal';

export const calendarCourseEditsSchema = {
  type: 'array',
  minItems: 1,
  maxItems: 200,
  description:
    'Add, update prescriptions, or delete courses in the current plan. Supply complete executable definitions for ADD or prescription UPDATE. Read course ids and revisions first. Candidate keys for ADD are stable UUIDs, reused when revising the same pending course.',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['kind'],
    properties: {
      kind: { type: 'string', enum: ['ADD', 'UPDATE', 'DELETE'] },
      candidateKey: { type: 'string', format: 'uuid' },
      workoutId: { type: 'string', minLength: 1 },
      expectedRevision: { type: 'integer', minimum: 0 },
      targetDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      workout: {
        type: 'object',
        additionalProperties: false,
        required: ['sportType', 'definition'],
        properties: {
          sportType: { type: 'string', enum: [...PLAN_SPORT_TYPES] },
          sportDefinitionCode: { type: 'string' },
          name: { type: 'string', maxLength: 160 },
          notes: { type: 'string', maxLength: 2000 },
          definition: {
            type: 'object',
            additionalProperties: false,
            required: ['kind', 'version', 'source', 'text'],
            properties: {
              kind: { type: 'string', enum: ['ENDURANCE', 'STRENGTH'] },
              version: { type: 'integer', enum: [1] },
              source: { type: 'string', enum: ['TEXT'] },
              text: {
                type: 'string', minLength: 1, maxLength: 6000,
                description: WORKOUT_DSL_CONTRACT_LINES.join('\n').replace(/`structureKind`/g, '`definition.kind`'),
              },
            },
          },
        },
      },
    },
  },
};

/** Tool calls must use the same validated calendar edit DTO as the product. */
export function validatedCalendarCourseEdits(value: PlanCalendarEdit[]) {
  if (!Array.isArray(value) || !value.length || value.length > 200)
    throw new BadRequestException('Provide one to 200 calendar course edits');
  const edits = value.map((edit) => plainToInstance(CalendarEditDto, edit));
  if (
    edits.some(
      (edit) =>
        validateSync(edit, { whitelist: true, forbidNonWhitelisted: true })
          .length,
    )
  )
    throw new BadRequestException(
      'Provide valid course ids, revisions, dates and workout definitions',
    );
  return edits as PlanCalendarEdit[];
}
