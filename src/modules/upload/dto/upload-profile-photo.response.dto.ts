import { ApiProperty } from '@nestjs/swagger';

export class UploadProfilePhotoResponseDto {
  @ApiProperty({
    format: 'uri',
    example:
      'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/550e8400-e29b-41d4-a716-446655440000.png',
  })
  photoUrl!: string;
}
