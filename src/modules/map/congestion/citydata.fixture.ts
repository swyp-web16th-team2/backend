// 2026-12-09 광화문·덕수궁(POI009) 실제 응답을 줄인 테스트용 데이터.

export function citydataBody(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    'SeoulRtd.citydata_ppltn': [
      {
        AREA_NM: '광화문·덕수궁',
        AREA_CD: 'POI009',
        AREA_CONGEST_LVL: '보통',
        AREA_CONGEST_MSG:
          '사람이 몰려있을 수 있지만 크게 붐비지는 않아요. 도보 이동에 큰 제약이 없어요.',
        AREA_PPLTN_MIN: '44000',
        AREA_PPLTN_MAX: '46000',
        PPLTN_TIME: '2026-12-09 10:50',
        FCST_YN: 'Y',
        FCST_PPLTN: [
          {
            FCST_TIME: '2026-12-09 12:00',
            FCST_CONGEST_LVL: '붐빔',
            FCST_PPLTN_MIN: '52000',
            FCST_PPLTN_MAX: '54000',
          },
        ],
        ...overrides,
      },
    ],
    RESULT: {
      'RESULT.CODE': 'INFO-000',
      'RESULT.MESSAGE': '정상 처리되었습니다.',
    },
  };
}
