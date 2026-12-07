import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ErrorDetailDto {
  @ApiProperty({
    description:
      '검증 실패가 발생한 요청 필드 경로 (중첩 필드는 점(.) 구분, 경로 파라미터·루트 레벨 오류는 `_root`)',
    example: 'host.nickname',
  })
  field!: string;

  @ApiProperty({
    description:
      '해당 필드의 검증 실패 사유 (사용자에게 표시 가능한 한국어 메시지)',
    example: '닉네임은 2자 이상 8자 이하로 입력해 주세요.',
  })
  reason!: string;
}

export class ErrorResponseDto {
  @ApiProperty({
    description:
      '프론트엔드 분기 처리용 기계 판독 에러 코드 (UPPER_SNAKE_CASE). 5xx 에러(500/502/503, 단 /health 제외)는 보안상 항상 `INTERNAL_SERVER_ERROR`로 통일됩니다.',
    example: 'VALIDATION_ERROR',
  })
  code!: string;

  @ApiProperty({
    description:
      '사용자에게 그대로 노출하거나 토스트로 표시할 수 있는 한국어 안내 메시지',
    example: '입력값이 올바르지 않습니다.',
  })
  message!: string;

  @ApiPropertyOptional({
    type: [ErrorDetailDto],
    description:
      '필드 단위 입력값 검증 실패 상세 목록. Zod 기반 400 `VALIDATION_ERROR`일 때만 포함되며, 그 외 에러에서는 키 자체가 생략됩니다.',
  })
  details?: ErrorDetailDto[];
}
