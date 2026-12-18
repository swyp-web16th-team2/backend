import { z } from 'zod';
import { countGraphemes } from '../../../common/validation/grapheme-length.js';

const MAX_CONTENT_GRAPHEMES = 2000;
const MAX_CONTENT_CODE_UNITS = 8000;
const MAX_PAGE_PATH_LENGTH = 500;

export const createBugReportRequestSchema = z
  .object({
    content: z
      .string({ error: '오류 제보 내용을 입력해 주세요.' })
      .trim()
      .overwrite((value) => value.normalize('NFC'))
      .refine((value) => countGraphemes(value) >= 1, {
        message: '오류 제보 내용을 입력해 주세요.',
      })
      .refine(
        (value) =>
          value.length <= MAX_CONTENT_CODE_UNITS &&
          countGraphemes(value) <= MAX_CONTENT_GRAPHEMES,
        {
          message: '오류 제보 내용은 2,000자 이하로 입력해 주세요.',
        },
      )
      .meta({
        description:
          '사용자가 바텀시트에 입력한 오류 제보 본문 (앞뒤 공백 제거 및 NFC 정규화 후 1~2,000자)',
        examples: [
          '공유하기 버튼을 눌러도 카카오톡 공유 기능이 실행하지 않아요ㅠ',
        ],
      }),
    pagePath: z
      .string({ error: '페이지 경로는 문자열이어야 합니다.' })
      .trim()
      .max(MAX_PAGE_PATH_LENGTH, '페이지 경로는 500자 이하로 입력해 주세요.')
      .transform((value) => (value.length > 0 ? value : null))
      .nullable()
      .optional()
      .meta({
        description:
          '제보 당시 브라우저 현재 경로 (`location.pathname`, 선택 입력, 빈 문자열은 null로 저장)',
        examples: ['/space/voting/550e8400-e29b-41d4-a716-446655440000/wating'],
      }),
    roomId: z
      .uuid({ error: 'roomId는 올바른 UUID 형식이어야 합니다.' })
      .transform((id) => id.toLowerCase())
      .nullable()
      .optional()
      .meta({
        description: '현재 화면 URL의 모임 공간 ID (UUID, 선택 입력)',
        examples: ['550e8400-e29b-41d4-a716-446655440000'],
      }),
    meetingId: z
      .uuid({ error: 'meetingId는 올바른 UUID 형식이어야 합니다.' })
      .transform((id) => id.toLowerCase())
      .nullable()
      .optional()
      .meta({
        description: '현재 화면 URL의 모임 회차 ID (UUID, 선택 입력)',
        examples: ['660e8400-e29b-41d4-a716-446655440000'],
      }),
  })
  .meta({
    description: '오류 제보 접수 요청 본문',
    examples: [
      {
        content:
          '공유하기 버튼을 눌러도 카카오톡 공유 기능이 실행하지 않아요ㅠ',
        pagePath: '/space/voting/550e8400-e29b-41d4-a716-446655440000/wating',
        roomId: '550e8400-e29b-41d4-a716-446655440000',
        meetingId: null,
      },
    ],
  });

export type CreateBugReportRequestBody = z.infer<
  typeof createBugReportRequestSchema
>;
