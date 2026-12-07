import { ApiProperty } from '@nestjs/swagger';
import type { MeetingStatusValue } from '../../auth/auth.entity.js';
import { FIXED_TASTES } from '../space-taste.constants.js';

export class MyInputStartingPointDto {
  @ApiProperty({ example: '강남역' })
  name!: string;

  @ApiProperty({ example: '서울 강남구 강남대로 396' })
  address!: string;

  @ApiProperty({ example: 37.4979 })
  latitude!: number;

  @ApiProperty({ example: 127.0276 })
  longitude!: number;

  @ApiProperty({ format: 'date-time' })
  completedAt!: string;
}

export class MyInputProposedPlaceDto {
  @ApiProperty({ format: 'uuid' })
  candidateId!: string;

  @ApiProperty({ example: '서울숲공원' })
  name!: string;

  @ApiProperty({ type: String, nullable: true, example: '공원' })
  category!: string | null;

  @ApiProperty({ example: '서울 성동구 뚝섬로 273' })
  address!: string;

  @ApiProperty({ type: String, nullable: true, example: '서울숲역' })
  subwayLine!: string | null;

  @ApiProperty({ example: 37.5444 })
  latitude!: number;

  @ApiProperty({ example: 127.0374 })
  longitude!: number;

  @ApiProperty({ type: String, nullable: true, example: 'kakao-123' })
  externalPlaceId!: string | null;
}

export class MeetingInputProgressDto {
  @ApiProperty({ example: 4 })
  expectedMembers!: number;

  @ApiProperty({ example: 1 })
  completedMembers!: number;
}

export class MyInputResponseDto {
  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ format: 'uuid' })
  meetingId!: string;

  @ApiProperty({
    enum: ['COLLECTING', 'VOTING', 'VOTE_CLOSED', 'CONFIRMED', 'ENDED'],
    example: 'COLLECTING',
  })
  meetingStatus!: MeetingStatusValue;

  @ApiProperty({ example: true })
  completed!: boolean;

  @ApiProperty({ type: MyInputStartingPointDto, nullable: true })
  startingPoint!: MyInputStartingPointDto | null;

  @ApiProperty({
    type: [String],
    enum: [...FIXED_TASTES],
    example: ['맛집', '카페', '야경'],
  })
  tastes!: string[];

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  tasteCompletedAt!: string | null;

  @ApiProperty({ type: MyInputProposedPlaceDto, nullable: true })
  proposedPlace!: MyInputProposedPlaceDto | null;

  @ApiProperty({ example: false })
  placeProposalSkipped!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  placeProposalCompletedAt!: string | null;

  @ApiProperty({ type: MeetingInputProgressDto })
  progress!: MeetingInputProgressDto;
}
