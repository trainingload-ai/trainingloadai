import { describe, expect, it, jest } from '@jest/globals';
import { ExternalProviderWebhookDispatcherService } from '../external-provider-webhook-dispatcher.service';
import type { ExternalProviderWebhookInboxEvent } from '../external-provider-webhook-inbox.service';

describe('ExternalProviderWebhookDispatcherService', () => {
  function createService() {
    const inbox = {
      claim: jest
        .fn<(...args: unknown[]) => Promise<unknown[]>>()
        .mockResolvedValue([]),
      countOutstanding: jest.fn(async () => 0),
      defer: jest.fn(async () => 1),
      markDone: jest.fn(async () => ({})),
      markIgnored: jest.fn(async () => ({})),
      markFailed: jest.fn(async () => ({})),
      releaseUnstarted: jest.fn(async (_jobs: unknown[]) => ({})),
    };
    const service = new ExternalProviderWebhookDispatcherService(
      {
        get: jest.fn((key: string) => {
          if (key === 'thirdPartyWebhookWorker.batchSize') return 10;
          if (key === 'thirdPartyWebhookWorker.maxAttempts') return 8;
          return undefined;
        }),
      } as never,
      inbox as never,
      { subscribe: jest.fn() } as never,
    );
    return { inbox, service };
  }

  it('never reserves subsequent attempts while persisting a failure', async () => {
    const { inbox, service } = createService();
    inbox.claim.mockResolvedValueOnce([
      {
        id: 'first',
        attempts: 8,
        locked_at: new Date(),
        event_type: 'activity',
        external_user_id: null,
        payload: {},
      },
    ]);
    inbox.markFailed.mockRejectedValueOnce(new Error('db unavailable'));
    const process = jest.fn(async () => {
      throw new Error('provider unavailable');
    });
    service.register({ provider: 'garmin', label: 'fixture', process });
    await expect(service.drainAll()).rejects.toThrow('db unavailable');
    expect(process).toHaveBeenCalledTimes(1);
    expect(inbox.claim).toHaveBeenCalledTimes(1);
    expect(inbox.claim).toHaveBeenCalledWith(
      'garmin',
      expect.objectContaining({ batchSize: 1 }),
    );
    expect(inbox.releaseUnstarted).not.toHaveBeenCalled();
  });

  it('returns the unstarted claim if shutdown occurs while polling', async () => {
    const { inbox, service } = createService();
    const event = {
      id: 'last',
      attempts: 8,
      locked_at: new Date(),
      payload: {},
    };
    inbox.claim.mockImplementationOnce(async () => {
      service.onModuleDestroy();
      return [event];
    });
    const process = jest.fn(async () => 'DONE' as const);
    service.register({ provider: 'garmin', label: 'fixture', process });
    await service.drainAll();
    expect(inbox.releaseUnstarted).toHaveBeenCalledWith([event]);
    expect(process).not.toHaveBeenCalled();
  });

  it('owns DONE and IGNORED transitions for provider adapters', async () => {
    const { inbox, service } = createService();
    inbox.claim
      .mockResolvedValueOnce([
        {
          id: 'event-1',
          event_type: 'handled',
          external_user_id: 'athlete-1',
          attempts: 1,
          payload: {},
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'event-2',
          event_type: 'ignored',
          external_user_id: 'athlete-1',
          attempts: 1,
          payload: {},
        },
      ]);
    service.register<Record<string, never>>({
      provider: 'intervals_icu',
      label: 'Intervals.icu',
      process: jest.fn(
        async (
          event: ExternalProviderWebhookInboxEvent<Record<string, never>>,
        ) => (event.event_type === 'ignored' ? 'IGNORED' : 'DONE'),
      ),
    });

    await service.drainAll();

    expect(inbox.markDone).toHaveBeenCalledWith('event-1');
    expect(inbox.markIgnored).toHaveBeenCalledWith('event-2');
  });

  it('defers quota waits without declaring success or failure', async () => {
    const { inbox, service } = createService();
    const lockedAt = new Date(),
      until = new Date(Date.now() + 60000);
    inbox.claim.mockResolvedValueOnce([
      {
        id: 'limited',
        event_type: 'file',
        attempts: 8,
        locked_at: lockedAt,
        payload: {},
      },
    ]);
    service.register({
      provider: 'garmin',
      label: 'test',
      process: async () => ({ deferUntil: until, scopeKey: 'app:opaque' }),
    });
    await service.drainAll();
    expect(inbox.defer).toHaveBeenCalledWith({
      id: 'limited',
      attempts: 8,
      lockedAt,
      until,
      scopeKey: 'app:opaque',
    });
    expect(inbox.markDone).not.toHaveBeenCalled();
    expect(inbox.markFailed).not.toHaveBeenCalled();
  });

  it('owns retry transitions when a provider adapter throws', async () => {
    const { inbox, service } = createService();
    inbox.claim.mockResolvedValueOnce([
      {
        id: 'event-3',
        event_type: 'failed',
        external_user_id: 'athlete-1',
        attempts: 2,
        payload: {},
      },
    ]);
    service.register<Record<string, never>>({
      provider: 'garmin',
      label: 'Garmin',
      process: jest.fn(async () => {
        throw new Error('provider failed');
      }),
    });

    await service.drainAll();

    expect(inbox.markFailed).toHaveBeenCalledWith({
      id: 'event-3',
      attempts: 2,
      maxAttempts: 8,
      error: expect.objectContaining({ message: 'provider failed' }),
    });
  });
});
