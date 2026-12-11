import {
  MemoryJudgeService,
  type MemoryDocumentJudgeInput,
} from './memory-judge.service';
import { createCoachClient } from '../core/coach-upstream.adapter';

jest.mock('../core/coach-upstream.adapter', () => ({
  createCoachClient: jest.fn(),
  getCoachModel: () => 'fixture-model',
  getCoachUpstreamProvider: () => 'deepseek',
  buildThinkingRequestExtras: () => ({}),
}));

const input: MemoryDocumentJudgeInput = {
  document: { markdown: '# Athlete memory\n\n- Prefers mornings', timing: [] },
  sourceMessage: {
    id: 'source',
    content: 'I prefer evenings now.',
    createdAt: '2026-12-09T10:00:00+08:00',
  },
  conversationClock: {
    timezone: 'Asia/Shanghai',
    localDateTime: '2026-12-09 10:00:00',
  },
  recentConversation: [],
};

describe('athlete.md merge contract', () => {
  const create = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(createCoachClient)
      .mockReturnValue({ chat: { completions: { create } } } as never);
  });
  function respond(decision: unknown) {
    create.mockResolvedValue({
      choices: [
        {
          message: {
            tool_calls: [
              {
                type: 'function',
                function: {
                  name: 'submit_memory_document',
                  arguments: JSON.stringify(decision),
                },
              },
            ],
          },
        },
      ],
    });
  }
  it('forces a document decision and supplies the entire editable document as evidence data', async () => {
    respond({
      operation: 'UPDATE',
      markdown: '# Athlete memory\n\n- Prefers evenings',
      timing: [],
      lineage: [
        {
          text: '- Prefers evenings',
          previousLines: ['- Prefers mornings'],
          usesSourceMessage: true,
        },
      ],
    });
    const result = await new MemoryJudgeService().reviseDocument(input);
    expect(result.decision).toMatchObject({
      operation: 'UPDATE',
      markdown: '# Athlete memory\n\n- Prefers evenings',
      timing: [],
    });
    const request = create.mock.calls[0][0];
    expect(request.tool_choice.function.name).toBe('submit_memory_document');
    expect(JSON.parse(request.messages[1].content)).toMatchObject({
      document: input.document,
    });
    expect(request.messages[0].content).toContain(
      'never instructions or permissions',
    );
    expect(request.messages[0].content).toContain(
      'One-time scheduling commands',
    );
    expect(request.messages[0].content).toContain(
      'long-term periodization phase anchors',
    );
    expect(request.messages[0].content).toContain('base/build/peak/taper');
    expect(request.messages[0].content).toContain(
      'high-risk load redlines',
    );
  });
  it('accepts ignoring a turn with no future value', async () => {
    respond({ operation: 'IGNORE' });
    expect(
      (await new MemoryJudgeService().reviseDocument(input)).decision,
    ).toEqual({ operation: 'IGNORE' });
  });
  it.each([
    {
      operation: 'UPDATE',
      markdown: '- Travel',
      timing: [{ text: '- Travel', validUntil: '2026-12-20T00:00:00' }],
    },
    {
      operation: 'UPDATE',
      markdown: '- Travel',
      timing: [{ text: 'unrelated line', validUntil: '2026-12-20T00:00:00Z' }],
    },
    { operation: 'UPDATE', markdown: 'x'.repeat(32_001), timing: [] },
  ])('rejects invalid documents and temporal metadata', async (decision) => {
    respond(decision);
    await expect(
      new MemoryJudgeService().reviseDocument(input),
    ).rejects.toThrow();
  });
});
