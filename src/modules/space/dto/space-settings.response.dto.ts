import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SpaceMeetingSummaryDto } from './space.response.dto.js';

export class SpaceSettingsResponseDto {
  @ApiProperty({ format: 'uuid', description: '모임 공간 ID' })
  spaceId!: string;

  @ApiProperty({ example: '대학동기', description: '모임 공간 이름' })
  spaceName!: string;

  @ApiPropertyOptional({
    type: SpaceMeetingSummaryDto,
    nullable: true,
    description: '최신 모임 회차 요약 정보',
  })
  meeting!: SpaceMeetingSummaryDto | null;
}
