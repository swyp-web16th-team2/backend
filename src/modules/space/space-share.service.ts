import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { CollectingSnapshot } from './space-collecting.entity.js';
import type {
  RecordSpaceShareCommand,
  SpaceShareResult,
} from './space-share.entity.js';
import { SpaceShareRepository } from './space-share.repository.js';

@Injectable()
export class SpaceShareService {
  constructor(private readonly spaceShareRepository: SpaceShareRepository) {}

  async hasSpace(spaceId: string): Promise<boolean> {
    return this.spaceShareRepository.spaceExists(spaceId);
  }

  async getCollectingSnapshot(
    spaceId: string,
  ): Promise<CollectingSnapshot | null> {
    return this.spaceShareRepository.findCollectingSnapshot(spaceId);
  }

  async getShare(spaceId: string): Promise<SpaceShareResult> {
    const result = await this.spaceShareRepository.findMeetingShare(spaceId);
    if (!result) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEETING_NOT_FOUND',
        '모임 정보를 찾을 수 없습니다.',
      );
    }
    return result;
  }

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
