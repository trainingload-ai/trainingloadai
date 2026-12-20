import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '@/prisma/prisma.service';
import { AthleteMemoryDocumentService } from '@/athlete-memory/application/athlete-memory-document.service';
import { AthleteMemoryPreferenceService } from '@/athlete-memory/application/athlete-memory-preference.service';
import {
  MEMORY_DOCUMENT_MAX_LENGTH,
  validateMemoryDocument,
  type MemoryDocumentTiming,
} from '@/athlete-memory/domain/memory-document';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';
import { CapabilityError, CapabilityInputError } from '../capability.types';

const isoDateTime = z.string().datetime({ offset: true });
const dateSchema = z.string().date();

const timingRuleSchema = z
  .object({
    text: z.string().trim().min(1).max(1_000),
    validUntil: isoDateTime.optional(),
    reviewAfter: isoDateTime.optional(),
  })
  .strict()
  .refine(
    (value) => Boolean(value.validUntil || value.reviewAfter),
    'At least one of validUntil or reviewAfter must be provided',
  );

const getMemoryInput = z.object({}).strict();
const getMemoryOutput = z.object({
  name: z.literal('athlete.md'),
  enabled: z.boolean(),
  markdown: z.string(),
  version: z.number().int().nonnegative(),
  updatedAt: isoDateTime,
  maxLength: z.number().int().positive(),
  timing: z.array(
    z.object({
      text: z.string(),
      validUntil: isoDateTime.optional(),
      reviewAfter: isoDateTime.optional(),
    }),
  ),
});

const updateMemoryInput = z
  .object({
    expectedVersion: z
      .number()
      .int()
      .nonnegative()
      .describe(
        'Optimistic concurrency version from get_athlete_memory. Update is rejected if athlete.md changed since you read it.',
      ),
    mode: z
      .enum(['replace', 'append_section'])
      .default('replace')
      .describe(
        'Use "replace" with the full updated markdown document, or "append_section" to append bullet lines under a specific markdown heading without rewriting unrelated sections.',
      ),
    markdown: z
      .string()
      .max(MEMORY_DOCUMENT_MAX_LENGTH)
      .optional()
      .describe('Full athlete.md markdown content when mode is "replace".'),
    sectionHeading: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .optional()
      .describe(
        'Markdown heading (e.g. "## Injuries & Constraints") when mode is "append_section".',
      ),
    lines: z
      .array(z.string().trim().min(1).max(1_000))
      .min(1)
      .max(30)
      .optional()
      .describe(
        'Lines to append under sectionHeading when mode is "append_section".',
      ),
    timingUpserts: z
      .array(timingRuleSchema)
      .max(30)
      .optional()
      .describe(
        'Optional line-level expiration (validUntil) or review reminder (reviewAfter) rules matching exact lines in the resulting markdown.',
      ),
  })
  .strict()
  .refine(
    (value) =>
      value.mode === 'replace'
        ? typeof value.markdown === 'string'
        : Boolean(value.sectionHeading && value.lines?.length),
    'Provide markdown for mode="replace", or sectionHeading and lines for mode="append_section"',
  );

const updateMemoryOutput = getMemoryOutput.extend({
  mode: z.enum(['replace', 'append_section']),
  previousVersion: z.number().int().nonnegative(),
});

const listMarkersInput = z
  .object({
    from: dateSchema,
    to: dateSchema,
    types: z
      .array(
        z.enum(['REST', 'SICK', 'INJURED', 'VACATION', 'AVAILABILITY', 'NOTE']),
      )
      .min(1)
      .max(6)
      .optional(),
  })
  .strict()
  .refine((value) => value.from <= value.to, 'from must not be later than to')
  .refine(
    (value) =>
      new Date(`${value.to}T00:00:00Z`).getTime() -
        new Date(`${value.from}T00:00:00Z`).getTime() <=
      366 * 86_400_000,
    'calendar marker range cannot exceed 366 days',
  );

const listMarkersOutput = z.object({
  range: z.object({ from: dateSchema, to: dateSchema }),
  items: z
    .array(
      z.object({
        id: z.string(),
        date: dateSchema,
        type: z.enum([
          'REST',
          'SICK',
          'INJURED',
          'VACATION',
          'AVAILABILITY',
          'NOTE',
        ]),
        note: z.string().nullable(),
        source: z.string(),
        updatedAt: isoDateTime,
      }),
    )
    .max(366),
});

function appendLinesToSection(
  currentMarkdown: string,
  sectionHeading: string,
  linesToAdd: readonly string[],
): string {
  const normalizedHeading = sectionHeading.startsWith('#')
    ? sectionHeading.trim()
    : `## ${sectionHeading.trim()}`;
  const trimmed = currentMarkdown.trimEnd();
  if (!trimmed) {
    return `${normalizedHeading}\n${linesToAdd.join('\n')}\n`;
  }
  const existingLines = trimmed.split('\n');
  const headingIndex = existingLines.findIndex(
    (line) => line.trim().toLowerCase() === normalizedHeading.toLowerCase(),
  );
  if (headingIndex === -1) {
    return `${trimmed}\n\n${normalizedHeading}\n${linesToAdd.join('\n')}\n`;
  }
  let insertAt = existingLines.length;
  for (let idx = headingIndex + 1; idx < existingLines.length; idx += 1) {
    if (/^#{1,6}\s+/.test(existingLines[idx].trim())) {
      insertAt = idx;
      break;
    }
  }
  const existingSet = new Set(existingLines.map((line) => line.trim()));
  const uniqueAdditions = linesToAdd.filter(
    (line) => !existingSet.has(line.trim()),
  );
  if (!uniqueAdditions.length) {
    return `${trimmed}\n`;
  }
  while (
    insertAt > headingIndex + 1 &&
    existingLines[insertAt - 1].trim() === ''
  ) {
    insertAt -= 1;
  }
  existingLines.splice(insertAt, 0, ...uniqueAdditions);
  return `${existingLines.join('\n')}\n`;
}

@Injectable()
export class AthleteMemoryCapabilityProvider implements AgentCapabilityProvider {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional() private readonly documents?: AthleteMemoryDocumentService,
    @Optional() private readonly preferences?: AthleteMemoryPreferenceService,
  ) {}

  private resolveDocuments(): AthleteMemoryDocumentService {
    const resolved =
      this.documents ??
      this.moduleRef?.get(AthleteMemoryDocumentService, { strict: false });
    if (!resolved) {
      throw new CapabilityError(
        'UNAVAILABLE',
        'Athlete memory service is unavailable in this runtime.',
      );
    }
    return resolved;
  }

  private resolvePreferences(): AthleteMemoryPreferenceService | null {
    if (this.preferences) return this.preferences;
    try {
      return (
        this.moduleRef?.get(AthleteMemoryPreferenceService, {
          strict: false,
        }) ?? null
      );
    } catch {
      return null;
    }
  }

  async readEnabled(userId: string) {
    const preferences = this.resolvePreferences();
    if (!preferences || !(await preferences.isEnabled(userId)))
      throw new CapabilityError(
        'MEMORY_DISABLED',
        'Enable athlete memory in Trainingload.ai before reading.',
      );
    return this.resolveDocuments().read(userId);
  }

  definitions(): AgentCapabilityDefinition[] {
    return [
      this.getAthleteMemory(),
      this.updateAthleteMemory(),
      this.listCalendarMarkers(),
    ];
  }

  private getAthleteMemory(): AgentCapabilityDefinition<
    typeof getMemoryInput,
    typeof getMemoryOutput
  > {
    return {
      name: 'get_athlete_memory',
      title: 'Read athlete memory document (athlete.md)',
      description:
        'Read the persistent athlete.md memory document (goals, injuries, schedule constraints, coaching preferences, and timed notes) plus its optimistic-concurrency version. Call this before coaching decisions or before calling update_athlete_memory.',
      inputSchema: getMemoryInput,
      outputSchema: getMemoryOutput,
      requiredScopes: ["memory:read"],
      outputBudgetBytes: 64 * 1024,
      execute: async (context) => {
        const documents = this.resolveDocuments();
        const preferences = this.resolvePreferences();
        const [enabled, doc] = await Promise.all([
          preferences
            ? preferences.isEnabled(context.userId)
            : Promise.resolve(true),
          documents.read(context.userId),
        ]);
        return {
          name: 'athlete.md' as const,
          enabled,
          markdown: enabled ? doc.markdown : '',
          version: doc.version,
          updatedAt: doc.updatedAt.toISOString(),
          maxLength: Math.max(MEMORY_DOCUMENT_MAX_LENGTH, doc.markdown.length),
          timing: enabled ? doc.timing : [],
        };
      },
    };
  }

  private updateAthleteMemory(): AgentCapabilityDefinition<
    typeof updateMemoryInput,
    typeof updateMemoryOutput
  > {
    return {
      name: 'update_athlete_memory',
      title: 'Update athlete memory document (athlete.md)',
      description:
        'Persist durable athlete context (goals, injuries, availability, preferences) into athlete.md with strict expectedVersion optimistic concurrency. Requires explicit memory:write scope. Read trainingload://guide/athlete-memory and call get_athlete_memory first; preserve unrelated user notes.',
      inputSchema: updateMemoryInput,
      outputSchema: updateMemoryOutput,
      requiredScopes: ["memory:write"],
      advertiseForScopeUpgrade: true,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      rateLimit: {
        userPerMinute: 20,
        clientPerMinute: 60,
        toolPerMinute: 20,
        maxUserConcurrency: 1,
        maxToolConcurrency: 1,
      },
      outputBudgetBytes: 64 * 1024,
      execute: async (context, input) => {
        const documents = this.resolveDocuments();
        const preferences = this.resolvePreferences();
        const enabled = preferences
          ? await preferences.isEnabled(context.userId)
          : true;
        if (!enabled) {
          throw new CapabilityError(
            'MEMORY_DISABLED',
            'Athlete memory is disabled in this user account. Ask the user to enable Athlete Memory in Trainingload.ai before saving.',
          );
        }

        const current = await documents.read(context.userId);
        if (current.version !== input.expectedVersion) {
          throw new CapabilityError(
            'CONFLICT',
            `athlete.md version conflict: expected ${input.expectedVersion}, current is ${current.version}. Call get_athlete_memory to reload the latest document before retrying.`,
          );
        }

        const nextMarkdown =
          input.mode === 'replace'
            ? input.markdown!
            : appendLinesToSection(
                current.markdown,
                input.sectionHeading!,
                input.lines!,
              );

        const nextLines = new Set(
          nextMarkdown.split('\n').map((line) => line.trim()),
        );
        const retainedTiming = current.timing.filter((rule) =>
          nextLines.has(rule.text.trim()),
        );
        const timingByLine = new Map<string, MemoryDocumentTiming>(
          retainedTiming.map((rule) => [rule.text.trim(), rule]),
        );
        for (const upsert of input.timingUpserts ?? []) {
          timingByLine.set(upsert.text.trim(), {
            text: upsert.text,
            ...(upsert.validUntil ? { validUntil: upsert.validUntil } : {}),
            ...(upsert.reviewAfter ? { reviewAfter: upsert.reviewAfter } : {}),
          });
        }

        let validated: ReturnType<typeof validateMemoryDocument>;
        try {
          validated = validateMemoryDocument(
            {
              markdown: nextMarkdown,
              timing: [...timingByLine.values()],
            },
            current.markdown.length,
          );
        } catch (error) {
          throw new CapabilityInputError(
            error instanceof Error
              ? error.message
              : 'Invalid athlete.md update',
          );
        }

        const hasTimingChanges = Boolean(input.timingUpserts?.length);
        let saved;
        try {
          if (!hasTimingChanges) {
            saved = await documents.save({
              userId: context.userId,
              markdown: validated.markdown,
              expectedVersion: input.expectedVersion,
            });
          } else {
            saved = await this.prisma.$transaction(async (tx) => {
              const doc = await documents.save(
                {
                  userId: context.userId,
                  markdown: validated.markdown,
                  expectedVersion: input.expectedVersion,
                },
                { tx },
              );
              const updated = await tx.athleteMemoryDocument.update({
                where: { userId: context.userId },
                data: {
                  timing: JSON.parse(
                    JSON.stringify(validated.timing),
                  ) as Prisma.InputJsonValue,
                },
              });
              return {
                ...doc,
                timing: validated.timing,
                updatedAt: updated.updatedAt,
              };
            });
            await documents.notifyChanged(context.userId, 'CORRECTED');
          }
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : 'Could not update athlete.md';
          if (message.toLowerCase().includes('version conflict')) {
            throw new CapabilityError(
              'CONFLICT',
              'athlete.md changed concurrently; call get_athlete_memory and retry with the latest expectedVersion.',
            );
          }
          throw new CapabilityInputError(message);
        }

        return {
          name: 'athlete.md' as const,
          enabled: true,
          mode: input.mode,
          previousVersion: current.version,
          markdown: saved.markdown,
          version: saved.version,
          updatedAt: saved.updatedAt.toISOString(),
          maxLength: Math.max(
            MEMORY_DOCUMENT_MAX_LENGTH,
            saved.markdown.length,
          ),
          timing: saved.timing,
        };
      },
    };
  }

  private listCalendarMarkers(): AgentCapabilityDefinition<
    typeof listMarkersInput,
    typeof listMarkersOutput
  > {
    return {
      name: 'list_calendar_markers',
      title: 'List calendar day markers',
      description:
        'List athlete calendar day markers (REST, SICK, INJURED, VACATION, AVAILABILITY, NOTE) over a bounded date range to respect non-training days and life constraints.',
      inputSchema: listMarkersInput,
      outputSchema: listMarkersOutput,
      requiredScopes: ["memory:read"],
      execute: async (context, input) => {
        const from = new Date(`${input.from}T00:00:00.000Z`);
        const to = new Date(`${input.to}T23:59:59.999Z`);
        const rows = await this.prisma.calendarDayMarker.findMany({
          where: {
            userId: context.userId,
            date: { gte: from, lte: to },
            ...(input.types?.length ? { type: { in: input.types } } : {}),
          },
          orderBy: [{ date: 'asc' }],
          take: 366,
          select: {
            id: true,
            date: true,
            type: true,
            note: true,
            source: true,
            updatedAt: true,
          },
        });
        return {
          range: { from: input.from, to: input.to },
          items: rows.map((row) => ({
            id: row.id,
            date: row.date.toISOString().slice(0, 10),
            type: String(row.type) as z.infer<
              typeof listMarkersOutput
            >['items'][number]['type'],
            note: row.note ?? null,
            source: row.source,
            updatedAt: row.updatedAt.toISOString(),
          })),
        };
      },
    };
  }
}
