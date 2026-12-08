import { ApiProperty } from '@nestjs/swagger';
import { SpaceMeetingSummaryDto } from './space.response.dto.js';

export class CreateSpaceMeetingResponseDto {
  @ApiProperty({
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  spaceId!: string;

  @ApiProperty({
    example: '돼지꿀꿀모여라',
    description: '모임 공간 이름',
  })
  spaceName!: string;

  @ApiProperty({
    type: SpaceMeetingSummaryDto,
    description: '새로 생성된 모임 회차 요약 정보 (`status: "COLLECTING"`)',
  })
  meeting!: SpaceMeetingSummaryDto;
}
