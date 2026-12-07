import { ApiProperty } from '@nestjs/swagger';

export class SpaceShareResponseDto {
  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ format: 'uuid' })
  meetingId!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  sharedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  votingAutoStartAt!: string | null;
}
