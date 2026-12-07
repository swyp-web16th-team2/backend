import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  RecordSpaceShareCommand,
  SpaceShareResult,
} from './space-share.entity.js';
import { SpaceShareRepository } from './space-share.repository.js';

@Injectable()
export class SpaceShareService {
  constructor(private readonly spaceShareRepository: SpaceShareRepository) {}

  async recordShare(
    command: RecordSpaceShareCommand,
  ): Promise<SpaceShareResult> {
    const result = await this.spaceShareRepository.recordMeetingShare(command);
    if (!result) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEETING_NOT_FOUND',
        '모임 정보를 찾을 수 없습니다.',
      );
    }
    return result;
  }
}
