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

export const startingPointInputSchema = z.object({
  name: trimmedString('출발 위치명을', 100),
  address: trimmedString('출발 위치 주소를', 255),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
});

export const tastesInputSchema = z
  .array(
    z.enum(FIXED_TASTES, {
      error: '선택할 수 없는 취향 항목입니다.',
    }),
    { error: '오늘의 취향 목록을 입력해 주세요.' },
  )
  .length(3, '오늘의 취향은 정확히 3개를 선택해 주세요.')
  .refine((tastes) => new Set(tastes).size === 3, {
    message: '중복되지 않은 취향 3개를 선택해 주세요.',
  });

export const proposedPlaceInputSchema = z.object({
  name: trimmedString('제안 장소명을', 100),
  address: trimmedString('제안 장소 주소를', 255),
  category: optionalNullableTrimmedString('장소 카테고리는', 50),
  subwayLine: optionalNullableTrimmedString('인근 지하철역은', 50),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  externalPlaceId: optionalNullableTrimmedString('외부 장소 ID는', 100),
});

export const upsertMyInputRequestSchema = z.object({
  startingPoint: startingPointInputSchema,
  tastes: tastesInputSchema,
  proposedPlace: proposedPlaceInputSchema.nullable().optional(),
});

export type UpsertMyInputRequestBody = z.infer<
  typeof upsertMyInputRequestSchema
>;
