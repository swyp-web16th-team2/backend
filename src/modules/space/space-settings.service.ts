import { Transactional } from '@nestjs-cls/transactional';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  SpaceSettingsResult,
  UpdateSpaceSettingsCommand,
} from './space-settings.entity.js';
import { SpaceSettingsRepository } from './space-settings.repository.js';

@Injectable()
export class SpaceSettingsService {
  constructor(
    private readonly spaceSettingsRepository: SpaceSettingsRepository,
  ) {}

  async updateSettings(
    command: UpdateSpaceSettingsCommand,
  ): Promise<SpaceSettingsResult> {
    return this.persistSettings(command);
  }

  @Transactional()
  async persistSettings(
    command: UpdateSpaceSettingsCommand,
  ): Promise<SpaceSettingsResult> {
    if (!command.isHost) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'HOST_ONLY_ACTION',
        '모임장만 모임 설정을 변경할 수 있습니다.',
      );
    }

    return this.spaceSettingsRepository.updateSpaceSettings(command);
  }
}
