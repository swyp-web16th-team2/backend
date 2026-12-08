import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import { generateRandomNickname } from './space-nickname.constants.js';
import { SpaceRepository } from './space.repository.js';

export interface RandomNicknameResult {
  nickname: string;
}

@Injectable()
export class SpaceNicknameService {
  constructor(private readonly spaceRepository: SpaceRepository) {}

  async generateNickname(roomId?: string): Promise<RandomNicknameResult> {
    if (!roomId) {
      return {
        nickname: generateRandomNickname(),
      };
    }

    const existingNicknames =
      await this.spaceRepository.findProfileNicknamesBySpaceId(roomId);
    if (!existingNicknames) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'SPACE_NOT_FOUND',
        '존재하지 않는 모임 공간입니다.',
      );
    }

    return {
      nickname: generateRandomNickname(existingNicknames),
    };
  }
}
