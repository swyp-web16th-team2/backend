import { Transactional } from '@nestjs-cls/transactional';
import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  MyInputResult,
  UpsertMyInputCommand,
} from './space-my-input.entity.js';
import { SpaceCollectingGateway } from './space-collecting.gateway.js';
import { SpaceMyInputRepository } from './space-my-input.repository.js';

import { SpaceVotingService } from './space-voting.service.js';

@Injectable()
export class SpaceMyInputService {
  constructor(
    private readonly spaceMyInputRepository: SpaceMyInputRepository,
    private readonly collectingGateway: SpaceCollectingGateway,
    @Optional() private readonly votingService?: SpaceVotingService,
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

  async upsertMyInput(command: UpsertMyInputCommand): Promise<MyInputResult> {
    const result = await this.persistMyInput(command);
    // 커밋 이후에만 발행해 롤백된 입력이 푸시되지 않게 한다.
    await this.collectingGateway.publishUpdated(
      command.spaceId,
      'input_updated',
    );
    const voting = await this.votingService?.startAutomatically(
      command.spaceId,
      result.meetingId,
    );
    if (voting) return { ...result, meetingStatus: 'VOTING' };
    return result;
  }

  @Transactional()
  async persistMyInput(command: UpsertMyInputCommand): Promise<MyInputResult> {
    return this.spaceMyInputRepository.lockMeetingAndUpsertMyInput(command);
  }
}
