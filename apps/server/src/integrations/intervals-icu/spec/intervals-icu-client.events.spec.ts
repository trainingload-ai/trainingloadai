import {
  IntervalsIcuApiError,
  IntervalsIcuClient,
} from '../intervals-icu.client';

describe('IntervalsIcuClient event verification', () => {
  const client = new IntervalsIcuClient({ get: () => undefined } as never);
  afterEach(() => jest.restoreAllMocks());

  it('downloads the edited FIT and never silently falls back to the original file', async () => {
    const fetcher = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('edited-fit'));
    expect(
      (
        await client.downloadActivityFile('test-key', '123', {
          preferEdited: true,
        })
      ).endpoint,
    ).toBe('fit-file');
    expect(fetcher.mock.calls[0][0]).toBe(
      'https://intervals.icu/api/v1/activity/123/fit-file',
    );
    fetcher.mockClear();
    fetcher.mockResolvedValue(new Response('not ready', { status: 503 }));
    await expect(
      client.downloadActivityFile('test-key', '123', { preferEdited: true }),
    ).rejects.toMatchObject({ status: 503 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reads an event by identity without restricting its calendar date', async () => {
    const fetcher = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ id: 123, name: 'Moved' })),
      );
    await expect(client.getEvent('test-key', '123')).resolves.toMatchObject({
      id: 123,
    });
    expect(fetcher).toHaveBeenCalledWith(
      'https://intervals.icu/api/v1/athlete/0/events/123',
      expect.anything(),
    );
  });

  it('deletes exactly one event and explicitly disables deleting other events', async () => {
    const fetcher = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));
    await client.deleteEvent('test-key', '123');
    expect(fetcher).toHaveBeenCalledWith(
      'https://intervals.icu/api/v1/athlete/0/events/123?others=false',
      expect.objectContaining({ method: 'DELETE', body: undefined }),
    );
  });

  it.each([401, 403, 404, 503])(
    'preserves HTTP %s as a typed API failure',
    async (status) => {
      jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response('upstream failure', { status }));
      await expect(client.getEvent('test-key', '123')).rejects.toMatchObject({
        status,
        name: 'IntervalsIcuApiError',
      });
      await expect(
        client.deleteEvent('test-key', '123'),
      ).rejects.toBeInstanceOf(IntervalsIcuApiError);
    },
  );

  it('sends redirect_uri in POST /api/oauth/token form body when provided', async () => {
    const fetcher = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: 'tok-1',
          token_type: 'Bearer',
          scope: 'ACTIVITY:READ',
        }),
      ),
    );

    const token = await client.exchangeOAuthCode({
      clientId: '539',
      clientSecret: 'secret-123',
      code: 'auth-code-xyz',
      redirectUri: 'http://localhost:3001/intervals-icu/oauth/callback',
    });

    expect(token).toMatchObject({ access_token: 'tok-1' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://intervals.icu/api/oauth/token');
    expect(init?.method).toBe('POST');
    const body = init?.body as URLSearchParams;
    expect(body.get('client_id')).toBe('539');
    expect(body.get('client_secret')).toBe('secret-123');
    expect(body.get('code')).toBe('auth-code-xyz');
    expect(body.get('redirect_uri')).toBe(
      'http://localhost:3001/intervals-icu/oauth/callback',
    );
  });
});
