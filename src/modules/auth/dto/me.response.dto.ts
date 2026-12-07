import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  MEETING_STATUS_SWAGGER_DESCRIPTION,
  MEETING_STATUS_VALUES,
  type MeetingStatusValue,
} from '../auth.entity.js';

export class MeProfileDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ example: '윤하' })
  nickname!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  photoUrl!: string | null;

  @ApiProperty({ example: true })
  isHost!: boolean;

  @ApiProperty({ format: 'date-time' })
  joinedAt!: string;
}

export class MeSpaceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '강남번개' })
  name!: string;
}

export class MeMeetingInputStatusDto {
  @ApiProperty({ example: false })
  startingPointCompleted!: boolean;

  @ApiProperty({ example: false })
  tasteCompleted!: boolean;

  @ApiProperty({ example: false })
  placeProposalCompleted!: boolean;
}

export class MeMeetingDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '강남번개' })
  name!: string;

  @ApiProperty({ format: 'date-time' })
  scheduledAt!: string;

  @ApiProperty({ example: 4 })
  expectedMembers!: number;

  @ApiProperty({ example: 1 })
  currentMembers!: number;

  @ApiProperty({
    enum: [...MEETING_STATUS_VALUES],
    example: 'COLLECTING',
    description: MEETING_STATUS_SWAGGER_DESCRIPTION,
  })
  status!: MeetingStatusValue;

  @ApiProperty({ type: MeMeetingInputStatusDto })
  myInput!: MeMeetingInputStatusDto;
}

export class MeResponseDto {
  @ApiProperty({ type: MeProfileDto })
  profile!: MeProfileDto;

  @ApiProperty({ type: MeSpaceDto })
  space!: MeSpaceDto;

  @ApiPropertyOptional({ type: MeMeetingDto, nullable: true })
  meeting!: MeMeetingDto | null;
}
