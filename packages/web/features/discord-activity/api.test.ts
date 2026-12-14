import { afterEach, expect, it, vi } from 'vitest';
import { activityRequest, connectDiscord } from './api';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it.each(['desktop', 'mobile'])(
  'authorizes on %s and sends availability with its Activity token',
  async platform => {
    const clientId = '123456789012345678';
    const instanceId = 'i-123-gc-456-789';
    window.history.replaceState(
      null,
      '',
      `/discord-activity?frame_id=discord-frame&instance_id=${instanceId}&platform=${platform}`
    );

    function frame(payload: object) {
      queueMicrotask(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: 'https://discord.com',
            data: [1, payload],
          })
        );
      });
    }

    const postMessage = vi.fn(
      (message: [number, { cmd?: string; nonce?: string }]) => {
        const [opcode, payload] = message;
        if (opcode === 0) {
          frame({
            cmd: 'DISPATCH',
            evt: 'READY',
            nonce: null,
            data: {
              v: 1,
              config: {
                api_endpoint: '//discord.com/api',
                environment: 'production',
              },
            },
          });
        } else if (payload.cmd === 'AUTHORIZE') {
          frame({
            cmd: 'AUTHORIZE',
            evt: null,
            nonce: payload.nonce,
            data: { code: 'discord-oauth-code' },
          });
        } else if (payload.cmd === 'AUTHENTICATE') {
          frame({
            cmd: 'AUTHENTICATE',
            evt: null,
            nonce: payload.nonce,
            data: {
              access_token: 'discord-access-token',
              user: {
                id: '321',
                username: 'planner',
                discriminator: '0',
                public_flags: 0,
              },
              scopes: ['identify'],
              expires: '2030-01-01T00:00:00Z',
              application: {
                id: clientId,
                description: '',
                name: 'Groupi Planning',
              },
            },
          });
        }
      }
    );
    vi.spyOn(window, 'parent', 'get').mockReturnValue({
      postMessage,
    } as unknown as Window);
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json({
          accessToken: 'discord-access-token',
          sessionToken: 'groupi-session',
        })
      )
      .mockResolvedValueOnce(Response.json({ saved: true }));
    vi.stubGlobal('fetch', fetch);
    const controller = new AbortController();

    try {
      await expect(connectDiscord(clientId, controller.signal)).resolves.toBe(
        'groupi-session'
      );
      expect(postMessage.mock.calls.map(call => call[0])).toEqual([
        [
          0,
          expect.objectContaining({
            client_id: clientId,
            frame_id: 'discord-frame',
          }),
        ],
        [
          1,
          expect.objectContaining({
            cmd: 'AUTHORIZE',
            args: expect.objectContaining({ scope: ['identify'] }),
          }),
        ],
        [
          1,
          expect.objectContaining({
            cmd: 'AUTHENTICATE',
            args: { access_token: 'discord-access-token' },
          }),
        ],
      ]);
      expect(fetch).toHaveBeenCalledWith(
        '/activity-api/api/discord-activity',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            action: 'join',
            instanceId,
            code: 'discord-oauth-code',
          }),
          credentials: 'omit',
        })
      );
      const vote = {
        action: 'vote',
        optionId: 'date-option',
        status: 'MAYBE',
      } as const;
      await expect(
        activityRequest(vote, {
          token: 'groupi-session',
          signal: controller.signal,
        })
      ).resolves.toEqual({ saved: true });
      expect(fetch).toHaveBeenLastCalledWith(
        '/activity-api/api/discord-activity',
        expect.objectContaining({
          body: JSON.stringify(vote),
          headers: expect.objectContaining({
            Authorization: 'Bearer groupi-session',
          }),
          credentials: 'omit',
        })
      );
    } finally {
      controller.abort();
    }
  }
);
