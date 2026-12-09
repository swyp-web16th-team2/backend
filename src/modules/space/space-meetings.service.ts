import { Transactional } from '@nestjs-cls/transactional';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  CreateSpaceMeetingCommand,
  CreateSpaceMeetingResult,
} from './space-meetings.entity.js';
import { SpaceMeetingsRepository } from './space-meetings.repository.js';

@Injectable()
export class SpaceMeetingsService {
  constructor(
    private readonly spaceMeetingsRepository: SpaceMeetingsRepository,
  ) {}

  async createMeeting(
    command: CreateSpaceMeetingCommand,
  ): Promise<CreateSpaceMeetingResult> {
    return this.persistCreatedMeeting(command);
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
