import { describe, expect, it } from 'vitest';
import {
  ItsApiError,
  normalizeItsEvent,
  normalizeItsEvents,
  parseItsDateTime,
  parseItsEventResponse,
  parseItsMessage,
  type ItsEventItem,
} from './its-event.parser.js';

// 2026-12-22 서울 범위 실측 응답에서 가져온 예시.
const CITY_ROAD: ItsEventItem = {
  type: '기타',
  eventType: '공사',
  eventDetailType: '',
  startDate: '20261222090000',
  endDate: '',
  coordX: '126.888504',
  coordY: '37.561358',
  linkId: '',
  roadName: '',
  lanesBlocked: '',
  message:
    '<공사>::내부순환도로::한강공원난지지구::성산대교::1차로::[공사]2026년 도로시설물 보수',
};

const HIGHWAY_JAM: ItsEventItem = {
  type: '고속도로',
  eventType: '기타돌발',
  eventDetailType: '차량증가/정체',
  startDate: '20261222152725',
  coordX: '127.1224',
  coordY: '37.4169',
  roadName: '수도권제1순환선',
  message: '차량증가/정체',
};

const HIGHWAY_WORK: ItsEventItem = {
  type: '고속도로',
  eventType: '공사',
  eventDetailType: '작업',
  startDate: '20261222103041',
  coordX: '127.1535',
  coordY: '37.5681',
  roadName: '세종포천선',
  lanesBlocked: '1차로 차단',
  message: '(1차로)터널시설물보수작업중',
};

describe('parseItsEventResponse', () => {
  it('resultCode 0이면 items를 돌려준다', () => {
    expect(
      parseItsEventResponse({
        header: { resultCode: 0, resultMsg: 'SUCCESS' },
        body: { totalCount: 1, items: [CITY_ROAD] },
      }),
    ).toEqual([CITY_ROAD]);
  });

  it('resultCode가 0이 아니면 ItsApiError', () => {
    expect(() =>
      parseItsEventResponse({ header: { resultCode: 99, resultMsg: 'ERR' } }),
    ).toThrow(ItsApiError);
  });
});

describe('parseItsDateTime', () => {
  it('YYYYMMDDHHMMSS(KST)를 Date로 바꾼다', () => {
    expect(parseItsDateTime('20261222152725')?.toISOString()).toBe(
      '2026-12-22T06:27:25.000Z',
    );
  });

  it('비었으면 null', () => {
    expect(parseItsDateTime('')).toBeNull();
  });
});

describe('parseItsMessage', () => {
  it('서울 시내 형식 메시지를 도로명·구간·차로·내용으로 나눈다', () => {
    expect(parseItsMessage(CITY_ROAD.message!)).toEqual({
      roadName: '내부순환도로',
      startNodeName: '한강공원난지지구',
      endNodeName: '성산대교',
      lanes: '1차로',
      content: '[공사]2026년 도로시설물 보수',
    });
  });

  it('형식이 아니면 null', () => {
    expect(parseItsMessage('(1차로)터널시설물보수작업중')).toBeNull();
  });
});

describe('normalizeItsEvent', () => {
  it('서울 시내 공사를 지도 도로통제 형식으로 바꾼다', () => {
    const incident = normalizeItsEvent(CITY_ROAD);

    expect(incident).toMatchObject({
      accType: 'ITS',
      type: 'CONSTRUCTION',
      description: '[공사]2026년 도로시설물 보수\n-통제 : 1차로',
      linkId: null,
      roadName: '내부순환도로',
      startNodeName: '한강공원난지지구',
      endNodeName: '성산대교',
      lat: 37.561358,
      lng: 126.888504,
      expectedClearAt: null,
    });
    expect(incident?.accId).toMatch(/^ITS-[0-9a-f]{16}$/);
  });

  it('형식이 아닌 고속도로 공사는 원문과 차단 차로를 쓴다', () => {
    expect(normalizeItsEvent(HIGHWAY_WORK)).toMatchObject({
      type: 'CONSTRUCTION',
      description: '(1차로)터널시설물보수작업중\n-통제 : 1차로 차단',
      roadName: '세종포천선',
      startNodeName: null,
    });
  });

  it('정체 정보는 뺀다', () => {
    expect(normalizeItsEvent(HIGHWAY_JAM)).toBeNull();
  });

  it('교통사고는 ACCIDENT, 행사 문구는 RALLY_EVENT로 분류한다', () => {
    expect(
      normalizeItsEvent({ ...HIGHWAY_WORK, eventType: '교통사고' })?.type,
    ).toBe('ACCIDENT');
    expect(
      normalizeItsEvent({
        ...HIGHWAY_WORK,
        eventType: '기타돌발',
        message: '마라톤 대회로 차로 통제',
      })?.type,
    ).toBe('RALLY_EVENT');
  });

  it('좌표나 시작 시각이 없으면 null', () => {
    expect(normalizeItsEvent({ ...CITY_ROAD, coordY: '' })).toBeNull();
    expect(normalizeItsEvent({ ...CITY_ROAD, startDate: '' })).toBeNull();
  });
});

describe('normalizeItsEvents', () => {
  it('좌표 자릿수만 다른 중복은 하나로 합치고 정체는 뺀다', () => {
    const duplicate = {
      ...CITY_ROAD,
      coordX: '126.888549',
      coordY: '37.561341',
    };

    const result = normalizeItsEvents([CITY_ROAD, duplicate, HIGHWAY_JAM]);

    expect(result).toHaveLength(1);
    expect(result[0].roadName).toBe('내부순환도로');
  });
});
