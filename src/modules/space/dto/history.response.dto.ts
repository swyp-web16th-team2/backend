import { ApiProperty } from '@nestjs/swagger';

export class HistoryConfirmedPlaceDto {
  @ApiProperty({ example: '서울숲' })
  name!: string;

  @ApiProperty({ example: '서울 성동구 뚝섬로 273' })
  address!: string;

  @ApiProperty({ example: 37.5444 })
  latitude!: number;

  @ApiProperty({ example: 127.0374 })
  longitude!: number;
}

export class SpaceHistoryItemDto {
  @ApiProperty({ format: 'uuid' })
  meetingId!: string;

  @ApiProperty({ example: '돼지꿀꿀모여라' })
  name!: string;

  @ApiProperty({ format: 'date-time' })
  scheduledAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endedAt!: string | null;

  @ApiProperty({ example: 3 })
  expectedMembers!: number;

  @ApiProperty({ example: 3 })
  participantCount!: number;

  @ApiProperty({ type: HistoryConfirmedPlaceDto })
  confirmedPlace!: HistoryConfirmedPlaceDto;
}

export class SpaceHistoryResponseDto {
  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ type: [SpaceHistoryItemDto] })
  items!: SpaceHistoryItemDto[];
}
