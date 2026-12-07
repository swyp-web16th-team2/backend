import { ApiProperty } from '@nestjs/swagger';

export class UploadProfilePhotoResponseDto {
  @ApiProperty({
    format: 'uri',
    description:
      '업로드된 프로필 사진의 공개 URL (`POST /api/spaces`의 `host.photoUrl` 또는 `POST /api/spaces/:roomId/profiles`의 `photoUrl`에 그대로 전달)',
    example:
      'https://yiuhwvartiqlgtsuidag.supabase.co/storage/v1/object/public/profile-photos/profiles/550e8400-e29b-41d4-a716-446655440000.png',
  })
  photoUrl!: string;
}
