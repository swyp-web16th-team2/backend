import { describe, expect, it, vi } from 'vitest';
import { CitydataClient } from './citydata.client.js';
import { CitydataApiError } from './citydata.parser.js';

describe('CitydataClient', () => {
  const client = new CitydataClient();

  it('인증키가 없으면 NOT_CONFIGURED', async () => {
    const err = (await client
      .fetchArea('POI009', { apiKey: '' })
      .catch((error: unknown) => error)) as CitydataApiError;
    expect(err).toBeInstanceOf(CitydataApiError);
    expect(err.code).toBe('NOT_CONFIGURED');
  });

  it('장소 코드로 citydata_ppltn을 JSON으로 요청한다', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('{"ok":true}', { status: 200 }));

    const body = await client.fetchArea('POI009', {
      apiKey: 'test-key',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(body).toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://openapi.seoul.go.kr:8088/test-key/json/citydata_ppltn/1/5/POI009',
    );
  });

  it('HTTP 오류·네트워크 오류는 인증키를 남기지 않고 던진다', async () => {
    for (const fetchMock of [
      vi.fn().mockResolvedValue(new Response('', { status: 500 })),
      vi.fn().mockRejectedValue(new TypeError('fetch failed')),
    ]) {
      const err = (await client
        .fetchArea('POI009', {
          apiKey: 'secret-key',
          fetchFn: fetchMock as unknown as typeof fetch,
        })
        .catch((error: unknown) => error)) as CitydataApiError;
      expect(err).toBeInstanceOf(CitydataApiError);
      expect(err.message).not.toContain('secret-key');
    }
  });
});
