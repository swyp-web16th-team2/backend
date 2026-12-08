import { ApiProperty, getSchemaPath } from '@nestjs/swagger';
import {
  MEETING_STATUS_SWAGGER_DESCRIPTION,
  MEETING_STATUS_VALUES,
  type MeetingStatusValue,
} from '../../auth/auth.entity.js';

export class HomeConfirmedPlaceDto {
  @ApiProperty({ example: '서울숲' })
  name!: string;

  @ApiProperty({ example: '서울 성동구 뚝섬로 273' })
  address!: string;

  @ApiProperty({ example: 37.5444 })
  latitude!: number;

  @ApiProperty({ example: 127.0374 })
  longitude!: number;
}

export class SpaceHomeResponseDto {
  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ example: '강남번개' })
  spaceName!: string;

  @ApiProperty({
    type: 'integer',
    example: 4,
    description: '모임 공간에 참여한 프로필 수',
  })
  memberCount!: number;

  @ApiProperty({
    format: 'uuid',
    description: '현재 모임(가장 최근에 만든 모임) ID',
  })
  meetingId!: string;

  @ApiProperty({ example: '연말 모임' })
  meetingName!: string;

  @ApiProperty({
    enum: [...MEETING_STATUS_VALUES],
    example: 'CONFIRMED',
    description: MEETING_STATUS_SWAGGER_DESCRIPTION,
  })
  status!: MeetingStatusValue;

  @ApiProperty({ format: 'date-time' })
  scheduledAt!: string;

  @ApiProperty({
    type: 'integer',
    example: 3,
    description:
      'KST 날짜 기준 모임까지 남은 일수. 0이면 당일(D-Day), 양수면 D-n, 음수면 모임 날짜가 지남',
  })
  dDay!: number;

  @ApiProperty({ description: '현재 세션이 모임장인지 여부' })
  isHost!: boolean;

  @ApiProperty({
    nullable: true,
    anyOf: [
      { $ref: getSchemaPath(HomeConfirmedPlaceDto) },
      { type: 'object', nullable: true, enum: [null] },
    ],
    description:
      '확정 장소. CONFIRMED·ENDED 상태일 때만 값이 있고 확정 전에는 null',
  })
  confirmedPlace!: HomeConfirmedPlaceDto | null;

  @ApiProperty({
    description:
      '모임 종료 버튼 노출 여부. 모임장 + CONFIRMED + 모임 날짜(KST)가 지났을 때(다음 날 0시부터)만 true',
  })
  canEnd!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: '모임 종료 시각. ENDED가 아니면 null',
  })
  endedAt!: string | null;
}

export class EndMeetingResponseDto {
  @ApiProperty({ format: 'uuid' })
  meetingId!: string;

  @ApiProperty({
    enum: [...MEETING_STATUS_VALUES],
    example: 'ENDED',
    description: MEETING_STATUS_SWAGGER_DESCRIPTION,
  })
  status!: MeetingStatusValue;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endedAt!: string | null;
}
