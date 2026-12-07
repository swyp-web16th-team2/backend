import { ApiProperty } from '@nestjs/swagger';

export class RandomNicknameResponseDto {
  @ApiProperty({
    example: '신나는수달',
    description:
      '생성된 랜덤 닉네임 (2~8자, `roomId` 전달 시 해당 공간 기존 참여자와 중복되지 않음)',
  })
  nickname!: string;
}
