import { z } from 'zod';

export const placeSearchQuerySchema = z.object({
  q: z
    .string({ error: '검색어를 입력해 주세요.' })
    .trim()
    .min(1, '검색어를 입력해 주세요.')
    .max(100, '검색어는 최대 100자까지 입력할 수 있습니다.')
    .meta({
      description: '장소/역/지역 검색어 (앞뒤 공백 제거 후 1~100자)',
      examples: ['서울숲'],
    }),
  page: z.coerce
    .number({ error: '페이지 번호는 숫자여야 합니다.' })
    .int('페이지 번호는 정수여야 합니다.')
    .min(1, '페이지 번호는 1 이상이어야 합니다.')
    .max(45, '페이지 번호는 45 이하여야 합니다.')
    .default(1)
    .meta({
      description: '결과 페이지 번호 (1~45, 기본 1)',
      examples: [1],
    }),
  size: z.coerce
    .number({ error: '페이지당 결과 수는 숫자여야 합니다.' })
    .int('페이지당 결과 수는 정수여야 합니다.')
    .min(1, '페이지당 결과 수는 1 이상이어야 합니다.')
    .max(15, '페이지당 결과 수는 15 이하여야 합니다.')
    .default(15)
    .meta({
      description: '페이지당 결과 개수 (1~15, 기본 15)',
      examples: [15],
    }),
});

export type PlaceSearchQuery = z.infer<typeof placeSearchQuerySchema>;
