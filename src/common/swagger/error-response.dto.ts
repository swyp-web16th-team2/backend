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
      '프론트엔드 분기 처리용 기계 판독 에러 코드 (`UPPER_SNAKE_CASE`). 전역 예외 필터(`HttpExceptionFilter`)가 처리하는 애플리케이션 5xx 에러(500/502/503, 단 `/health` 503 프로브 제외)는 보안상 항상 `INTERNAL_SERVER_ERROR`로 통일됩니다. (`/api/docs*` Basic Auth 미들웨어는 필터 외부에서 동작)',
    example: 'VALIDATION_ERROR',
  })
  code!: string;

  @ApiProperty({
    description:
      '오류 안내 메시지. 도메인·검증 예외(`AppException`)는 사용자에게 노출 가능한 한국어 메시지이지만, JSON/multipart 파서 및 프레임워크 예외(`BAD_REQUEST`, `NOT_FOUND`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE` 등)는 영어 메시지가 내려올 수 있으므로 프론트엔드 UI 분기 및 문구 표시는 반드시 `code` 기준으로 처리하세요.',
    example: '입력값이 올바르지 않습니다.',
  })
  message!: string;

  @ApiPropertyOptional({
    type: [ErrorDetailDto],
    description:
      '필드 단위 입력값 검증 실패 상세 목록. Zod 기반 400 `VALIDATION_ERROR`일 때만 포함되며, 그 외 에러(파서 오류·업로드 파일 오류 포함)에서는 키 자체가 생략됩니다.',
  })
  details?: ErrorDetailDto[];
}
