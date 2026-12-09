import { describe, expect, it } from 'vitest';
import { citydataBody } from './citydata.fixture.js';
import {
  CitydataApiError,
  parseCitydataResponse,
  parseCitydataTime,
} from './citydata.parser.js';

describe('parseCitydataResponse', () => {
  it('실제 응답 형식을 혼잡도로 바꾼다', () => {
    expect(parseCitydataResponse(citydataBody())).toEqual({
      areaCode: 'POI009',
      level: 'NORMAL',
      message:
        '사람이 몰려있을 수 있지만 크게 붐비지는 않아요. 도보 이동에 큰 제약이 없어요.',
      populationMin: 44000,
      populationMax: 46000,
      measuredAt: new Date('2026-12-09T01:50:00.000Z'),
    });
  });

  it.each([
    ['여유', 'RELAXED'],
    ['보통', 'NORMAL'],
    ['약간 붐빔', 'SLIGHTLY_CROWDED'],
    ['붐빔', 'CROWDED'],
  ])('혼잡도 "%s"는 %s', (label, expected) => {
    expect(
      parseCitydataResponse(citydataBody({ AREA_CONGEST_LVL: label })).level,
    ).toBe(expected);
  });

  it('인구 숫자가 비어 있으면 null로 둔다', () => {
    const result = parseCitydataResponse(
      citydataBody({ AREA_PPLTN_MIN: '', AREA_PPLTN_MAX: undefined }),
    );
    expect(result.populationMin).toBeNull();
    expect(result.populationMax).toBeNull();
  });

  it('결과 코드가 정상이 아니면 CitydataApiError', () => {
    const run = () =>
      parseCitydataResponse({
        RESULT: {
          'RESULT.CODE': 'INFO-100',
          'RESULT.MESSAGE': '인증키가 유효하지 않습니다.',
        },
      });
    expect(run).toThrow(CitydataApiError);
    expect(run).toThrow('인증키가 유효하지 않습니다.');
  });

  it.each([
    [{ AREA_CONGEST_LVL: '매우 붐빔' }],
    [{ PPLTN_TIME: '' }],
    [{ AREA_CD: '' }],
  ])('모르는 단계·시각·코드면 CitydataApiError (%j)', (overrides) => {
    expect(() => parseCitydataResponse(citydataBody(overrides))).toThrow(
      CitydataApiError,
    );
  });
});

describe('parseCitydataTime', () => {
  it('KST 시각을 UTC Date로 바꾼다', () => {
    expect(parseCitydataTime('2026-12-09 00:05')?.toISOString()).toBe(
      '2026-12-08T15:05:00.000Z',
    );
  });

  it.each(['2026-12-09', '2026-02-30 10:00', '2026-12-09 24:00', 'abc'])(
    '형식이 틀리면 null (%s)',
    (value) => {
      expect(parseCitydataTime(value)).toBeNull();
    },
  );
});
