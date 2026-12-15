import { describe, expect, it, vi } from 'vitest';
import { TopisApiError } from './acc-info.parser.js';
import {
  parseLinkInfoXml,
  TopisLinkInfoClient,
} from './topis-link-info.client.js';

// 2026-12-15 실제 응답 형식.
const LINK_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><LinkInfo><list_total_count>1</list_total_count><RESULT><CODE>INFO-000</CODE><MESSAGE>정상 처리되었습니다</MESSAGE></RESULT><row><link_id>1230029600</link_id><road_name>탄천동로</road_name><st_node_nm>종합운동장삼거리</st_node_nm><ed_node_nm>청담IC</ed_node_nm><map_dist>285</map_dist><reg_cd>123</reg_cd></row></LinkInfo>`;

const NO_DATA_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><RESULT><CODE>INFO-200</CODE><MESSAGE>해당하는 데이터가 없습니다.</MESSAGE></RESULT>`;

const INVALID_KEY_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><RESULT><CODE>INFO-100</CODE><MESSAGE>인증키가 유효하지 않습니다.</MESSAGE></RESULT>`;

describe('parseLinkInfoXml', () => {
  it('도로명과 구간 시작·끝 지점을 읽는다', () => {
    expect(parseLinkInfoXml(LINK_XML)).toEqual({
      roadName: '탄천동로',
      startNodeName: '종합운동장삼거리',
      endNodeName: '청담IC',
    });
  });

  it('데이터가 없으면 null', () => {
    expect(parseLinkInfoXml(NO_DATA_XML)).toBeNull();
  });

  it('인증키 오류는 TopisApiError', () => {
    expect(() => parseLinkInfoXml(INVALID_KEY_XML)).toThrow(TopisApiError);
  });
});

describe('TopisLinkInfoClient', () => {
  it('link_id로 LinkInfo를 1건 조회하고, 에러 메시지에 인증키를 남기지 않는다', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response(LINK_XML, { status: 200 }));
    const client = new TopisLinkInfoClient();

    const info = await client.fetchLinkInfo('1230029600', {
      apiKey: 'secret-key',
      fetchFn,
    });

    expect(info?.roadName).toBe('탄천동로');
    expect(fetchFn.mock.calls[0][0]).toBe(
      'http://openapi.seoul.go.kr:8088/secret-key/xml/LinkInfo/1/1/1230029600',
    );

    fetchFn.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(
      client.fetchLinkInfo('1230029600', { apiKey: 'secret-key', fetchFn }),
    ).rejects.toThrow(/^(?!.*secret-key).*$/);
  });

  it('인증키가 없으면 NOT_CONFIGURED', async () => {
    const client = new TopisLinkInfoClient();
    await expect(
      client.fetchLinkInfo('1', { apiKey: '', fetchFn: vi.fn() }),
    ).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});
