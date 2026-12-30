import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { AiDataConsentService } from '@/ai-data-consent/ai-data-consent.service';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { CoachTurnOrchestrator } from '../coach-turn-orchestrator.service';

function createOrchestrator(storedConsent: string | null = null) {
  const findUnique = jest.fn(async () =>
    storedConsent === null ? null : { value: storedConsent },
  );
  const aiDataConsent = new AiDataConsentService({
    settings: () => ({ findUnique, upsert: jest.fn() }),
  } as never);
  const orchestrator = new CoachTurnOrchestrator(
    {} as never,
    {} as never,
    {} as never,
    { t: (key: string) => key } as never,
    {} as never,
    aiDataConsent,
    { assertLegacyInput: jest.fn(async () => undefined) } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const sink = {
    start: jest.fn(() => undefined),
    emit: jest.fn(() => undefined),
    end: jest.fn(() => undefined),
    isClosed: () => false,
    onClose: jest.fn(() => undefined),
    offClose: jest.fn(() => undefined),
  };
  return { orchestrator, findUnique, sink };
}

describe('CoachTurnOrchestrator Cloud vs Self-host/Desktop consent gate', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.SELF_HOST_MODE;
    delete process.env.DEPLOYMENT_MODE;
    delete process.env.AI_PROVIDER;
    delete process.env.AI_COACH_PROVIDER;
    delete process.env.OPENAI_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
  });

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
  });

  it('Cloud: still enforces AI_DATA_CONSENT_REQUIRED (403 / 10015) when user has not consented', async () => {
    process.env.DEPLOYMENT_MODE = 'cloud';
    process.env.AI_PROVIDER = 'deepseek';
    const { orchestrator, findUnique, sink } = createOrchestrator(null);

    await expect(
      orchestrator.run({
        userId: 'cloud-user-1',
        session: { user: { id: 'cloud-user-1' } } as never,
        body: { q: 'hello', operationId: 'op-1' },
        sink,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: BUSINESS_ERROR_CODE.AI_DATA_CONSENT_REQUIRED,
        message: 'AI_DATA_CONSENT_REQUIRED',
      }),
    });
    expect(findUnique).toHaveBeenCalledTimes(1);
  });

  it('Self-host / Desktop without AI key: bypasses AiDataConsent and rejects with CAPABILITY_DISABLED instead of AI_DATA_CONSENT_REQUIRED', async () => {
    process.env.DEPLOYMENT_MODE = 'self-host';
    process.env.SELF_HOST_MODE = 'core-local';
    process.env.AI_PROVIDER = 'none';
    const { orchestrator, findUnique, sink } = createOrchestrator(null);

    await expect(
      orchestrator.run({
        userId: 'owner-1',
        session: { user: { id: 'owner-1' } } as never,
        body: { q: 'hello', operationId: 'op-1' },
        sink,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: BUSINESS_ERROR_CODE.CAPABILITY_DISABLED,
        message: 'SELF_HOST_CAPABILITY_DISABLED',
      }),
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('Self-host / Desktop with configured AI key: passes consent gate with zero AI_DATA_CONSENT DB reads', async () => {
    process.env.DEPLOYMENT_MODE = 'self-host';
    process.env.SELF_HOST_MODE = 'core-local';
    process.env.AI_PROVIDER = 'openai';
    process.env.OPENAI_API_KEY = 'sk-test';
    const { orchestrator, findUnique, sink } = createOrchestrator(null);

    // Passes both consent & provider gates and reaches prompt validation (missing_prompt)
    await expect(
      orchestrator.run({
        userId: 'owner-1',
        session: { user: { id: 'owner-1' } } as never,
        body: { q: '', operationId: 'op-1' },
        sink,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'common.error.missing_prompt',
      }),
    });
    expect(findUnique).not.toHaveBeenCalled();
  });
});
