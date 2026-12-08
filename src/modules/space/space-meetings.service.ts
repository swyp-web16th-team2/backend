import { Transactional } from '@nestjs-cls/transactional';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import { SpaceCollectingGateway } from './space-collecting.gateway.js';
import type {
  CreateSpaceMeetingCommand,
  CreateSpaceMeetingResult,
} from './space-meetings.entity.js';
import { SpaceMeetingsRepository } from './space-meetings.repository.js';

@Injectable()
export class SpaceMeetingsService {
  constructor(
    private readonly spaceMeetingsRepository: SpaceMeetingsRepository,
    private readonly collectingGateway: SpaceCollectingGateway,
  ) {}

  async createMeeting(
    command: CreateSpaceMeetingCommand,
  ): Promise<CreateSpaceMeetingResult> {
    const result = await this.persistCreatedMeeting(command);
    // 커밋 이후에만 발행해 롤백된 생성이 푸시되지 않게 한다.
    await this.collectingGateway.publishUpdated(
      result.spaceId,
      'settings_updated',
    );
    return result;
  }

  @Transactional()
  async persistCreatedMeeting(
    command: CreateSpaceMeetingCommand,
  ): Promise<CreateSpaceMeetingResult> {
    if (!command.isHost) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'HOST_ONLY_ACTION',
        '모임장만 새 모임을 추가할 수 있습니다.',
      );
    }

    return this.spaceMeetingsRepository.createMeetingInSpace(command);
  }
}
