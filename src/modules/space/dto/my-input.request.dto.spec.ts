import { describe, expect, it } from 'vitest';
import { upsertMyInputRequestSchema } from './my-input.request.dto.js';

describe('upsertMyInputRequestSchema', () => {
  const validStartingPoint = {
    name: ' 강남역 ',
    address: ' 서울 강남구 강남대로 396 ',
    latitude: 37.4979,
    longitude: 127.0276,
  };

  it('출발 위치, 중복 없는 취향 3개, 선택적 희망 장소가 유효하면 공백을 trim해 통과시킨다', () => {
    const parsed = upsertMyInputRequestSchema.parse({
      startingPoint: validStartingPoint,
      tastes: ['맛집', '카페', '야경'],
      proposedPlace: {
        name: ' 서울숲공원 ',
        address: ' 서울 성동구 뚝섬로 273 ',
        category: ' 공원 ',
        subwayLine: ' 서울숲역 ',
        latitude: 37.5444,
        longitude: 127.0374,
        externalPlaceId: ' kakao-123 ',
      },
    });

    expect(parsed).toEqual({
      startingPoint: {
        name: '강남역',
        address: '서울 강남구 강남대로 396',
        latitude: 37.4979,
        longitude: 127.0276,
      },
      tastes: ['맛집', '카페', '야경'],
      proposedPlace: {
        name: '서울숲공원',
        address: '서울 성동구 뚝섬로 273',
        category: '공원',
        subwayLine: '서울숲역',
        latitude: 37.5444,
        longitude: 127.0374,
        externalPlaceId: 'kakao-123',
      },
    });
  });

  it('proposedPlace가 null이거나 생략되어도 통과시킨다', () => {
    const withNull = upsertMyInputRequestSchema.parse({
      startingPoint: validStartingPoint,
      tastes: ['힐링', '여유', '산책'],
      proposedPlace: null,
    });
    expect(withNull.proposedPlace).toBeNull();

    const omitted = upsertMyInputRequestSchema.parse({
      startingPoint: validStartingPoint,
      tastes: ['힐링', '여유', '산책'],
    });
    expect(omitted.proposedPlace).toBeUndefined();
  });

  it.each([1, 2])('중복 없는 취향 %i개를 요청 순서대로 허용한다', (count) => {
    const tastes = ['야경', '맛집'].slice(0, count);
    const parsed = upsertMyInputRequestSchema.parse({
      startingPoint: validStartingPoint,
      tastes,
    });

    expect(parsed.tastes).toEqual(tastes);
  });

  it('tastes가 0개 또는 4개 이상이거나 중복 또는 미정의 취향이면 실패한다', () => {
    expect(() =>
      upsertMyInputRequestSchema.parse({
        startingPoint: validStartingPoint,
        tastes: [],
      }),
    ).toThrow();

    expect(() =>
      upsertMyInputRequestSchema.parse({
        startingPoint: validStartingPoint,
        tastes: ['맛집', '카페', '야경', '감성'],
      }),
    ).toThrow();

    expect(() =>
      upsertMyInputRequestSchema.parse({
        startingPoint: validStartingPoint,
        tastes: ['맛집', '맛집'],
      }),
    ).toThrow();

    expect(() =>
      upsertMyInputRequestSchema.parse({
        startingPoint: validStartingPoint,
        tastes: ['맛집', '카페', '등산코스'],
      }),
    ).toThrow();
  });

  it('출발 위치 또는 희망 장소의 좌표·필수 문자열·externalPlaceId가 유효하지 않으면 실패한다', () => {
    expect(() =>
      upsertMyInputRequestSchema.parse({
        startingPoint: {
          name: '   ',
          address: '서울 강남구',
          latitude: 37.5,
          longitude: 127.0,
        },
        tastes: ['맛집', '카페', '야경'],
      }),
    ).toThrow();

    expect(() =>
      upsertMyInputRequestSchema.parse({
        startingPoint: {
          name: '강남역',
          address: '서울 강남구',
          latitude: 91,
          longitude: 127.0,
        },
        tastes: ['맛집', '카페', '야경'],
      }),
    ).toThrow();

    expect(() =>
      upsertMyInputRequestSchema.parse({
        startingPoint: {
          name: '강남역',
          address: '서울 강남구',
          latitude: 37.5,
          longitude: -181,
        },
        tastes: ['맛집', '카페', '야경'],
      }),
    ).toThrow();

    expect(() =>
      upsertMyInputRequestSchema.parse({
        startingPoint: validStartingPoint,
        tastes: ['맛집', '카페', '야경'],
        proposedPlace: {
          name: '서울숲',
          address: '서울 성동구',
          latitude: 37.54,
          longitude: 127.03,
          externalPlaceId: '   ',
        },
      }),
    ).toThrow();
  });
});
