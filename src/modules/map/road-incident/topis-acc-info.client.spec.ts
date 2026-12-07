import { vi } from 'vitest';
import { TopisApiError } from './acc-info.parser.js';
import { NO_DATA_XML } from './acc-info.fixture.js';
import { TopisAccInfoClient } from './topis-acc-info.client.js';

describe('TopisAccInfoClient', () => {
  const client = new TopisAccInfoClient();

  it('인증키가 없으면 NOT_CONFIGURED를 던진다', async () => {
    const err = await client
      .fetchAccInfoXml({ apiKey: '' })
      .catch((error: unknown) => error);

    expect(err).toBeInstanceOf(TopisApiError);
    expect((err as TopisApiError).code).toBe('NOT_CONFIGURED');
  });

  it('xml 형식 AccInfo 주소로 GET 요청하고 본문을 돌려준다', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: vi.fn().mockResolvedValue(NO_DATA_XML),
    });

    const xml = await client.fetchAccInfoXml({
      apiKey: 'test-key',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(xml).toBe(NO_DATA_XML);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'http://openapi.seoul.go.kr:8088/test-key/xml/AccInfo/1/1000/',
    );
    expect(init.method).toBe('GET');
  });

  it('HTTP 오류면 상태 코드를 담아 던지고 인증키는 메시지에 넣지 않는다', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });

    const err = (await client
      .fetchAccInfoXml({
        apiKey: 'secret-key',
        fetchFn: fetchMock as unknown as typeof fetch,
      })
      .catch((error: unknown) => error)) as TopisApiError;

    expect(err.code).toBe('HTTP_500');
    expect(err.message).not.toContain('secret-key');
  });

  it('네트워크 오류면 NETWORK_ERROR로 던진다', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('fetch failed'));

    const err = (await client
      .fetchAccInfoXml({
        apiKey: 'secret-key',
        fetchFn: fetchMock as unknown as typeof fetch,
      })
      .catch((error: unknown) => error)) as TopisApiError;

    expect(err.code).toBe('NETWORK_ERROR');
    expect(err.message).not.toContain('secret-key');
  });
});
