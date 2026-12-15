import {
  classifyRoadIncidentType,
  isRoadIncidentActive,
  normalizeAccInfoRow,
  parseAccInfoXml,
  parseKstDateTime,
  TopisApiError,
} from './acc-info.parser.js';
import {
  accInfoRowXml,
  accInfoXml,
  CITY_HALL_TM,
  INVALID_KEY_XML,
  NO_DATA_XML,
  SAMPLE_ROWS,
} from './acc-info.fixture.js';

describe('parseAccInfoXml', () => {
  it('정상 응답에서 전체 건수와 row를 문자열 그대로 읽는다', () => {
    const xml = accInfoXml([
      SAMPLE_ROWS.accident,
      SAMPLE_ROWS.longConstruction,
    ]);

    const result = parseAccInfoXml(xml);

    expect(result.totalCount).toBe(2);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({
      accId: '981200',
      occrDate: '20261201',
      // 숫자로 바뀌면 '930'이 되므로 앞의 0이 남아 있는지 확인한다.
      occrTime: '0930',
      accType: 'A01',
      accDtype: '01B01',
      grs80tmX: '198047.53',
    });
  });

  it('row가 1건이어도 배열로 읽는다', () => {
    const result = parseAccInfoXml(accInfoXml([SAMPLE_ROWS.accident]));

    expect(result.rows).toHaveLength(1);
  });

  it('INFO-200(데이터 없음)은 빈 목록으로 돌려준다', () => {
    expect(parseAccInfoXml(NO_DATA_XML)).toEqual({ totalCount: 0, rows: [] });
  });

  it('INFO-000이 아닌 결과 코드는 TopisApiError로 던진다', () => {
    const run = () => parseAccInfoXml(INVALID_KEY_XML);

    expect(run).toThrow(TopisApiError);
    expect(run).toThrow('인증키가 유효하지 않습니다.');
  });

  it('XML이 아닌 응답이면 TopisApiError로 던진다', () => {
    expect(() => parseAccInfoXml('<html>점검 중</html>')).toThrow(
      TopisApiError,
    );
  });
});

describe('parseKstDateTime', () => {
  it('HHMM 형식을 KST로 읽는다', () => {
    expect(parseKstDateTime('20261201', '0930')?.toISOString()).toBe(
      '2026-12-01T00:30:00.000Z',
    );
  });

  it('HHMMSS 형식을 KST로 읽는다', () => {
    expect(parseKstDateTime('20261201', '093015')?.toISOString()).toBe(
      '2026-12-01T00:30:15.000Z',
    );
  });

  it('KST 자정 직후는 UTC 전날로 바뀐다', () => {
    expect(parseKstDateTime('20261201', '0010')?.toISOString()).toBe(
      '2026-11-30T15:10:00.000Z',
    );
  });

  it('시간이 비어 있으면 00:00:00으로 본다', () => {
    expect(parseKstDateTime('20261201', '')?.toISOString()).toBe(
      '2026-11-30T15:00:00.000Z',
    );
  });

  it.each([
    ['2026120', '0930'],
    ['20261301', '0930'],
    ['20260230', '0930'],
    ['20261201', '2460'],
    ['20261201', '09:30'],
    ['20261201', '09301'],
  ])('형식이 틀리거나 없는 날짜면 null (%s %s)', (date, time) => {
    expect(parseKstDateTime(date, time)).toBeNull();
  });
});

describe('classifyRoadIncidentType', () => {
  it.each([
    ['A01', 'ACCIDENT'],
    ['A02', 'ACCIDENT'],
    ['A04', 'CONSTRUCTION'],
    ['A10', 'RALLY_EVENT'],
  ] as const)('유형 코드 %s는 %s', (accType, expected) => {
    expect(classifyRoadIncidentType(accType, '')).toBe(expected);
  });

  it('모르는 코드면 문장 키워드로 분류한다', () => {
    expect(classifyRoadIncidentType('A99', '집회로 우회 운행')).toBe(
      'RALLY_EVENT',
    );
    expect(classifyRoadIncidentType('A99', '도로 공사 진행')).toBe(
      'CONSTRUCTION',
    );
  });

  it('코드도 키워드도 없으면 ETC', () => {
    expect(classifyRoadIncidentType('A11', '버스 노선 변경')).toBe('ETC');
  });
});

describe('normalizeAccInfoRow', () => {
  it('원문 줄바꿈(&#13;)을 풀어서 \\n으로 저장한다 (2026-12-15 운영 응답 형식)', () => {
    const xml = accInfoXml([
      accInfoRowXml({
        accId: '1071788',
        occrDate: '20260407',
        occrTime: '1000',
        expClrDate: '20270228',
        expClrTime: '2359',
        accType: 'A04',
        accDtype: '04B01',
        x: CITY_HALL_TM.x,
        y: CITY_HALL_TM.y,
        accInfo:
          '탄천나들목 및 봉은교 구조개선공사&#13;-일시 : 26.4.7(화)10:00~27.2.28(일) 23:59&#13;-장소 : 봉은교&#13;-통제 : 양방향 전면통제',
      }),
    ]);
    const [row] = parseAccInfoXml(xml).rows;

    const incident = normalizeAccInfoRow(row);

    expect(incident?.description).toBe(
      '탄천나들목 및 봉은교 구조개선공사\n-일시 : 26.4.7(화)10:00~27.2.28(일) 23:59\n-장소 : 봉은교\n-통제 : 양방향 전면통제',
    );
    expect(incident?.description).not.toContain('&#13;');
    expect(incident?.type).toBe('CONSTRUCTION');
    expect(incident?.linkId).toBe('1220000100');
  });

  it('row를 RoadIncident로 바꾼다(위경도 변환, 문장 공백 정리 포함)', () => {
    const [row] = parseAccInfoXml(accInfoXml([SAMPLE_ROWS.accident])).rows;

    const incident = normalizeAccInfoRow(row);

    expect(incident).toMatchObject({
      accId: '981200',
      accType: 'A01',
      accDtype: '01B01',
      type: 'ACCIDENT',
      description: '세종대로 시청앞 교차로 추돌사고로 1개 차로 통제',
    });
    expect(incident!.lat).toBeCloseTo(37.5663, 4);
    expect(incident!.lng).toBeCloseTo(126.9779, 4);
    expect(incident!.startedAt.toISOString()).toBe('2026-12-01T00:30:00.000Z');
    expect(incident!.expectedClearAt?.toISOString()).toBe(
      '2026-12-01T02:30:00.000Z',
    );
  });

  it('해제 예정 시각이 비어 있으면 null', () => {
    const [row] = parseAccInfoXml(
      accInfoXml([SAMPLE_ROWS.unknownCodeRally]),
    ).rows;

    expect(normalizeAccInfoRow(row)?.expectedClearAt).toBeNull();
  });

  it('좌표가 0이면 버린다', () => {
    const [row] = parseAccInfoXml(accInfoXml([SAMPLE_ROWS.noCoordinate])).rows;

    expect(normalizeAccInfoRow(row)).toBeNull();
  });

  it('발생 시각을 읽을 수 없으면 버린다', () => {
    const [row] = parseAccInfoXml(accInfoXml([SAMPLE_ROWS.accident])).rows;

    expect(normalizeAccInfoRow({ ...row, occrDate: '' })).toBeNull();
  });
});

describe('isRoadIncidentActive', () => {
  const startedAt = new Date('2026-12-01T00:30:00.000Z');
  const expectedClearAt = new Date('2026-12-01T02:30:00.000Z');

  it('발생 ~ 해제 예정 사이면 진행 중', () => {
    expect(
      isRoadIncidentActive(
        { startedAt, expectedClearAt },
        new Date('2026-12-01T01:00:00.000Z'),
      ),
    ).toBe(true);
  });

  it('아직 발생 전이면 진행 중이 아니다', () => {
    expect(
      isRoadIncidentActive(
        { startedAt, expectedClearAt },
        new Date('2026-12-01T00:00:00.000Z'),
      ),
    ).toBe(false);
  });

  it('해제 예정 시각이 지났으면 진행 중이 아니다', () => {
    expect(
      isRoadIncidentActive(
        { startedAt, expectedClearAt },
        new Date('2026-12-01T03:00:00.000Z'),
      ),
    ).toBe(false);
  });

  it('해제 예정 시각이 없으면 발생 이후 계속 진행 중으로 본다', () => {
    expect(
      isRoadIncidentActive(
        { startedAt, expectedClearAt: null },
        new Date('2027-01-01T00:00:00.000Z'),
      ),
    ).toBe(true);
  });
});
