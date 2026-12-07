import { ApiProperty } from '@nestjs/swagger';
import {
  MEETING_STATUS_SWAGGER_DESCRIPTION,
  MEETING_STATUS_VALUES,
  type MeetingStatusValue,
} from '../../auth/auth.entity.js';

export class SpaceMeetingSummaryDto {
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
}

export class SpaceHostProfileDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '윤하' })
  nickname!: string;

  @ApiProperty({ type: String, nullable: true })
  photoUrl!: string | null;

  @ApiProperty({ example: true })
  isHost!: boolean;
}

export class CreateSpaceResponseDto {
  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ example: '강남번개' })
  spaceName!: string;

  @ApiProperty({ type: SpaceMeetingSummaryDto })
  meeting!: SpaceMeetingSummaryDto;

  @ApiProperty({ type: SpaceHostProfileDto })
  profile!: SpaceHostProfileDto;
}

export class SpaceInvitationMeetingDto extends SpaceMeetingSummaryDto {
  @ApiProperty({ example: false })
  isFull!: boolean;
}

export class SpaceInfoResponseDto {
  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ example: '강남번개' })
  spaceName!: string;

  @ApiProperty({ example: '윤하' })
  hostNickname!: string;

  @ApiProperty({ type: SpaceInvitationMeetingDto })
  meeting!: SpaceInvitationMeetingDto;
}

export class SpaceProfileListItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '윤하' })
  nickname!: string;

  @ApiProperty({ type: String, nullable: true })
  photoUrl!: string | null;

  @ApiProperty({ example: true })
  isHost!: boolean;

  @ApiProperty({ format: 'date-time' })
  joinedAt!: string;
}

export class SpaceProfilesResponseDto {
  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ type: [SpaceProfileListItemDto] })
  profiles!: SpaceProfileListItemDto[];
}
