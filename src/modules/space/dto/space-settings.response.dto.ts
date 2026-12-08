import { ApiProperty, getSchemaPath } from '@nestjs/swagger';
import { SpaceMeetingSummaryDto } from './space.response.dto.js';

export class SpaceSettingsResponseDto {
  @ApiProperty({ format: 'uuid', description: '모임 공간 ID' })
  spaceId!: string;

  @ApiProperty({ example: '대학동기', description: '모임 공간 이름' })
  spaceName!: string;

  @ApiProperty({
    nullable: true,
    anyOf: [
      { $ref: getSchemaPath(SpaceMeetingSummaryDto) },
      { type: 'object', nullable: true, enum: [null] },
    ],
    description: '최신 모임 회차 요약 정보 (생성된 모임이 없으면 `null`)',
  })
  meeting!: SpaceMeetingSummaryDto | null;
}
