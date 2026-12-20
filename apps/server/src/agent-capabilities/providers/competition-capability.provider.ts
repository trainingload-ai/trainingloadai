import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CompetitionQueryService } from '@/api/competition/application/competition-query.service';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import { McpCursorService } from '../mcp-cursor.service';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';
import { CapabilityNotFoundError } from '../capability.types';

const date = z.string().date();
const inputSchema = z
  .object({
    from: date,
    to: date,
    limit: z.number().int().min(1).max(20).default(10),
    cursor: z.string().min(16).max(1_024).optional(),
  })
  .strict()
  .refine((value) => value.from <= value.to, 'from must not be later than to')
  .refine(
    (value) =>
      new Date(`${value.to}T00:00:00Z`).getTime() -
        new Date(`${value.from}T00:00:00Z`).getTime() <=
      399 * 86_400_000,
    'competition range cannot exceed 400 days',
  );
const itemSchema = z.object({
  id: z.string(),
  title: z.string(),
  sportType: z.string(),
  distanceKm: z.number().finite().nullable(),
  startDate: date,
  endDate: date.nullable(),
  startTimeMinute: z.number().int().nullable(),
  timezone: z.string().nullable(),
  importance: z.string(),
  goalType: z.string(),
  targetTimeSeconds: z.number().int().nullable(),
  location: z.string().nullable(),
  notes: z.string().nullable(),
  status: z.string(),
});
const outputSchema = z.object({
  items: z.array(itemSchema).max(20),
  nextCursor: z.string().nullable(),
});
const getInputSchema = z
  .object({ eventId: z.string().min(1).max(128) })
  .strict();
const getOutputSchema = z.object({ competition: itemSchema });

@Injectable()
export class CompetitionCapabilityProvider implements AgentCapabilityProvider {
  constructor(
    private readonly competitions: CompetitionQueryService,
    private readonly cursors: McpCursorService,
  ) {}

  definitions(): AgentCapabilityDefinition[] {
    return [this.listCompetitions(), this.getCompetition()];
  }

  private listCompetitions(): AgentCapabilityDefinition<
    typeof inputSchema,
    typeof outputSchema
  > {
    return {
      name: 'list_competitions',
      title: 'List competitions',
      description:
        'List the authorized athlete competitions in a bounded date range with opaque pagination.',
      inputSchema,
      outputSchema,
      requiredScopes: [MCP_SCOPE.COMPETITION_READ],
      execute: async (context, input) => {
        const offset = this.cursors.decode(
          input.cursor,
          'competitions',
          context.userId,
        );
        const rows = await this.competitions.listForMcp({
          userId: context.userId,
          from: new Date(`${input.from}T00:00:00.000Z`),
          to: new Date(`${input.to}T23:59:59.999Z`),
          offset,
          limit: input.limit,
        });
        return {
          items: rows.slice(0, input.limit).map((row) => this.item(row)),
          nextCursor:
            rows.length > input.limit
              ? this.cursors.encode(
                  'competitions',
                  context.userId,
                  offset + input.limit,
                )
              : null,
        };
      },
    };
  }

  private getCompetition(): AgentCapabilityDefinition<
    typeof getInputSchema,
    typeof getOutputSchema
  > {
    return {
      name: 'get_competition',
      title: 'Get competition',
      description:
        'Read one authorized competition by opaque event ID, including schedule, target, location, and notes. This tool never changes the event.',
      inputSchema: getInputSchema,
      outputSchema: getOutputSchema,
      requiredScopes: [MCP_SCOPE.COMPETITION_READ],
      execute: async (context, input) => {
        const row = await this.competitions.getForMcp(
          context.userId,
          input.eventId,
        );
        if (!row) {
          throw new CapabilityNotFoundError('Competition not found');
        }
        return { competition: this.item(row) };
      },
    };
  }

  private item(row: {
    id: string;
    title: string;
    sportType: unknown;
    distanceMeters: number | null;
    startDate: Date;
    endDate: Date | null;
    startTimeMinute: number | null;
    timezone: string | null;
    importance: unknown;
    goalType: unknown;
    targetTimeSeconds: number | null;
    location: string | null;
    notes: string | null;
    status: unknown;
  }) {
    return {
      id: row.id,
      title: row.title,
      sportType: String(row.sportType),
      distanceKm:
        row.distanceMeters == null
          ? null
          : Math.round((row.distanceMeters / 1000) * 100) / 100,
      startDate: row.startDate.toISOString().slice(0, 10),
      endDate: row.endDate?.toISOString().slice(0, 10) ?? null,
      startTimeMinute: row.startTimeMinute ?? null,
      timezone: row.timezone ?? null,
      importance: String(row.importance),
      goalType: String(row.goalType),
      targetTimeSeconds: row.targetTimeSeconds ?? null,
      location: row.location ?? null,
      notes: row.notes ?? null,
      status: String(row.status),
    };
  }
}
