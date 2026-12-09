import { describe, expect, it, jest } from '@jest/globals';
import { competitionProposeMutationTool } from '../mutationCompetitionEvent.tool';
import type { AiToolContext } from '../../tool.types';

describe('competition.propose_mutation contract (UI-only confirmation)', () => {
  it('accepts a DELETE proposal with eventId and expectedVersion without requiring userConfirmed', async () => {
    await expect(
      competitionProposeMutationTool.validateInput!({} as never, {
        action: 'DELETE',
        eventId: 'event-1',
        expectedVersion: 3,
      }),
    ).resolves.toEqual({ ok: true });
    expect(competitionProposeMutationTool.parameters.properties).not.toHaveProperty(
      'userConfirmed',
    );
  });

  it('rejects DELETE without eventId or expectedVersion', async () => {
    const result = await competitionProposeMutationTool.validateInput!(
      {} as never,
      {
        action: 'DELETE',
        eventId: 'event-1',
      },
    );
    expect(result).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('stages a pending proposal instead of writing directly to the database', async () => {
    const createProposal = jest.fn(async (args: any) => ({
      id: 'prop-comp-1',
      category: args.category,
      decisionType: 'ENTITY_COMPETITION_EVENT_MUTATION',
      state: 'PROPOSED',
      summary: args.summary,
      rationale: args.rationale ?? null,
      payload: args.payload,
      createdAt: '2026-12-09T08:00:00.000Z',
    }));
    const competitionEventMutate = jest.fn();
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      pendingProposals: { createProposal },
      coachTools: { competitionEventMutate },
    } as unknown as AiToolContext;

    const result = await competitionProposeMutationTool.execute(ctx, {
      action: 'CREATE',
      title: 'Shanghai Half Marathon',
      sportType: 'RUN',
      startDate: '2027-04-18',
      importance: 'CRITICAL',
      goalType: 'TARGET_TIME',
    });

    expect(result).toMatchObject({
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'competitions',
      proposal: {
        id: 'prop-comp-1',
        payload: {
          kind: 'competition_event_mutation',
          action: 'CREATE',
          title: 'Shanghai Half Marathon',
        },
      },
    });
    expect(createProposal).toHaveBeenCalledTimes(1);
    expect(competitionEventMutate).not.toHaveBeenCalled();
  });
});
