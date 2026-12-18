import { ApiProperty } from '@nestjs/swagger';

export class CreateBugReportResponseDto {
  @ApiProperty({
    format: 'uuid',
    description: '저장된 오류 제보 ID',
    example: '770e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    format: 'date-time',
    description: '오류 제보 접수 시각 (UTC ISO 8601)',
    example: '2026-12-18T00:30:00.000Z',
  })
  createdAt!: string;
}
