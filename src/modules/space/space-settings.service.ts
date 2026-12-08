import { Transactional } from '@nestjs-cls/transactional';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  SpaceSettingsResult,
  UpdateSpaceSettingsCommand,
} from './space-settings.entity.js';
import { SpaceCollectingGateway } from './space-collecting.gateway.js';
import { SpaceSettingsRepository } from './space-settings.repository.js';

@Injectable()
export class SpaceSettingsService {
  constructor(
    private readonly spaceSettingsRepository: SpaceSettingsRepository,
    private readonly collectingGateway: SpaceCollectingGateway,
  ) {}

  async updateSettings(
    command: UpdateSpaceSettingsCommand,
  ): Promise<SpaceSettingsResult> {
    const result = await this.persistSettings(command);
    // 커밋 이후에만 발행해 롤백된 수정이 푸시되지 않게 한다.
    await this.collectingGateway.publishUpdated(
      command.spaceId,
      'settings_updated',
    );
    return result;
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
