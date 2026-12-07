import { Transactional } from '@nestjs-cls/transactional';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  MyInputResult,
  UpsertMyInputCommand,
} from './space-my-input.entity.js';
import { SpaceMyInputRepository } from './space-my-input.repository.js';

@Injectable()
export class SpaceMyInputService {
  constructor(
    private readonly spaceMyInputRepository: SpaceMyInputRepository,
  ) {}

  async getMyInput(spaceId: string, profileId: string): Promise<MyInputResult> {
    const result = await this.spaceMyInputRepository.findMyInputByProfile(
      spaceId,
      profileId,
    );
    if (!result) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEETING_NOT_FOUND',
        '모임 정보를 찾을 수 없습니다.',
      );
    }
    return result;
  }

  @Transactional()
  async upsertMyInput(command: UpsertMyInputCommand): Promise<MyInputResult> {
    return this.spaceMyInputRepository.lockMeetingAndUpsertMyInput(command);
  }
}
