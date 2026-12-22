import { describe, expect, it, vi } from 'vitest';
import { ItsEventClient, SEOUL_EVENT_BOX } from './its-event.client.js';

const OK_BODY = {
  header: { resultCode: 0, resultMsg: 'SUCCESS' },
  body: { totalCount: 0, items: [] },
};

describe('ItsEventClient', () => {
  it('서울 범위 좌표로 eventInfo를 JSON으로 조회한다', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(OK_BODY)));
    const client = new ItsEventClient();

    await client.fetchEvents(SEOUL_EVENT_BOX, { apiKey: 'its-key', fetchFn });

    const url = new URL(fetchFn.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe(
      'https://openapi.its.go.kr:9443/eventInfo',
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      apiKey: 'its-key',
      type: 'all',
      eventType: 'all',
      minX: '126.76',
      maxX: '127.18',
      minY: '37.41',
      maxY: '37.72',
      getType: 'json',
    });
  });

  it('네트워크 오류 메시지에 인증키를 남기지 않는다', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    const client = new ItsEventClient();

    const request = client.fetchEvents(SEOUL_EVENT_BOX, {
      apiKey: 'secret-its-key',
      fetchFn,
    });

    await expect(request).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await expect(request).rejects.not.toThrow(/secret-its-key/);
  });

  it('인증키가 없으면 NOT_CONFIGURED', async () => {
    const client = new ItsEventClient();
    await expect(
      client.fetchEvents(SEOUL_EVENT_BOX, { apiKey: '', fetchFn: vi.fn() }),
    ).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});
