import { z } from 'zod';
import { FIXED_TASTES } from '../space-taste.constants.js';

function trimmedString(label: string, maxLength: number) {
  return z
    .string({ error: `${label} 입력해 주세요.` })
    .trim()
    .min(1, `${label} 입력해 주세요.`)
    .max(maxLength, `${label} 최대 ${maxLength}자까지 입력할 수 있습니다.`);
}

function optionalNullableTrimmedString(label: string, maxLength: number) {
  return z
    .string({ error: `${label} 형식이 올바르지 않습니다.` })
    .trim()
    .min(1, `${label} 빈 문자열일 수 없습니다.`)
    .max(maxLength, `${label} 최대 ${maxLength}자까지 입력할 수 있습니다.`)
    .nullable()
    .optional();
}

const latitudeSchema = z
  .number({ error: '위도를 입력해 주세요.' })
  .finite('올바른 위도 값이 아닙니다.')
  .min(-90, '위도는 -90 이상 90 이하여야 합니다.')
  .max(90, '위도는 -90 이상 90 이하여야 합니다.');

const longitudeSchema = z
  .number({ error: '경도를 입력해 주세요.' })
  .finite('올바른 경도 값이 아닙니다.')
  .min(-180, '경도는 -180 이상 180 이하여야 합니다.')
  .max(180, '경도는 -180 이상 180 이하여야 합니다.');

export const startingPointInputSchema = z
  .object({
    name: trimmedString('출발 위치명을', 100).meta({
      description: '출발 위치 이름/지점명 (앞뒤 공백 제거 후 1~100자)',
      examples: ['강남역'],
    }),
    address: trimmedString('출발 위치 주소를', 255).meta({
      description: '출발 위치 도로명/지번 주소 (앞뒤 공백 제거 후 1~255자)',
      examples: ['서울 강남구 강남대로 396'],
    }),
    latitude: latitudeSchema.meta({
      description: '출발 위치 위도 (-90 이상 90 이하)',
      examples: [37.4979],
    }),
    longitude: longitudeSchema.meta({
      description: '출발 위치 경도 (-180 이상 180 이하)',
      examples: [127.0276],
    }),
  })
  .meta({
    description: '참여자 출발 위치 정보',
  });

export const tastesInputSchema = z
  .array(
    z.enum(FIXED_TASTES, {
      error: '선택할 수 없는 취향 항목입니다.',
    }),
    { error: '오늘의 취향 목록을 입력해 주세요.' },
  )
  .min(1, '오늘의 취향은 최소 1개를 선택해 주세요.')
  .max(3, '오늘의 취향은 최대 3개를 선택해 주세요.')
  .refine((tastes) => new Set(tastes).size === tastes.length, {
    message: '같은 취향을 중복해서 선택할 수 없습니다.',
  })
  .meta({
    description:
      '오늘의 취향 목록 (고정 30종 중 중복 없이 1~3개 선택 필수. 서버가 배열 순서를 정렬하지 않고 요청 순서 그대로 저장·반환합니다)',
    uniqueItems: true,
    examples: [['맛집', '카페', '야경']],
  });

export const proposedPlaceInputSchema = z
  .object({
    name: trimmedString('제안 장소명을', 100).meta({
      description: '제안 장소 이름 (앞뒤 공백 제거 후 1~100자)',
      examples: ['서울숲공원'],
    }),
    address: trimmedString('제안 장소 주소를', 255).meta({
      description: '제안 장소 주소 (앞뒤 공백 제거 후 1~255자)',
      examples: ['서울 성동구 뚝섬로 273'],
    }),
    category: optionalNullableTrimmedString('장소 카테고리는', 50).meta({
      description:
        '장소 카테고리 (선택 입력, `null`/생략 가능, 빈 문자열 불가, 최대 50자)',
      examples: ['공원'],
    }),
    subwayLine: optionalNullableTrimmedString('인근 지하철역은', 50).meta({
      description:
        '인근 지하철역/호선명 (선택 입력, `null`/생략 가능, 빈 문자열 불가, 최대 50자)',
      examples: ['서울숲역'],
    }),
    latitude: latitudeSchema.meta({
      description: '제안 장소 위도 (-90 이상 90 이하)',
      examples: [37.5444],
    }),
    longitude: longitudeSchema.meta({
      description: '제안 장소 경도 (-180 이상 180 이하)',
      examples: [127.0374],
    }),
    externalPlaceId: optionalNullableTrimmedString('외부 장소 ID는', 100).meta({
      description:
        '외부 지도 장소 ID (선택 입력, `null`/생략 가능, 빈 문자열 불가, 최대 100자. `externalPlaceId` 전달 시 동일 ID 후보 → 정규화된 이름·주소가 같은 기존 무ID(`externalPlaceId: null`) `USER` 후보 순으로 재사용하며, `null`/생략 시 정규화된 이름·주소가 같은 기존 `USER` 후보(무ID 우선)를 재사용합니다)',
      examples: ['kakao-123'],
    }),
  })
  .meta({
    description: '참여자 희망 장소 제안 정보',
  });

export const upsertMyInputRequestSchema = z
  .object({
    startingPoint: startingPointInputSchema,
    tastes: tastesInputSchema,
    proposedPlace: proposedPlaceInputSchema.nullable().optional().meta({
      description:
        '희망 장소 제안 (0~1개 선택. `null` 또는 생략 시 장소 제안 건너뛰기(`placeProposalSkipped: true`)로 저장되며, 기존 제안 후보가 다른 후보로 바뀌거나 제거되었을 때 그 이전 후보가 `USER` 소스이고 다른 참여자의 제안 입력 참조가 남아 있지 않으면 자동 삭제됩니다)',
    }),
  })
  .meta({
    description:
      '내 출발 위치·오늘의 취향·희망 장소 제안 일괄 저장/수정 요청 본문',
    examples: [
      {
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
      },
    ],
  });

export type UpsertMyInputRequestBody = z.infer<
  typeof upsertMyInputRequestSchema
>;
