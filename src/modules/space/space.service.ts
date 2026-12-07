import { Transactional } from '@nestjs-cls/transactional';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import { hashPin } from '../auth/pin-hash.js';
import { SessionService } from '../auth/session.service.js';
import type {
  CreatedSpaceResult,
  CreateSpaceCommand,
  SpaceInvitationInfo,
} from './space.entity.js';
import { SpaceRepository } from './space.repository.js';

@Injectable()
export class SpaceService {
  constructor(
    private readonly spaceRepository: SpaceRepository,
    private readonly sessionService: SessionService,
  ) {}

  async createSpace(command: CreateSpaceCommand): Promise<CreatedSpaceResult> {
    // DB 트랜잭션 연결을 잡기 전에 CPU 비용이 큰 scrypt 해싱을 먼저 끝낸다.
    const pinHash = await hashPin(command.host.pin);
    return this.persistCreatedSpace(command, pinHash);
  }

  @Transactional()
  async persistCreatedSpace(
    command: CreateSpaceCommand,
    pinHash: string,
  ): Promise<CreatedSpaceResult> {
    const created = await this.spaceRepository.createSpaceWithHostAndMeeting({
      spaceName: command.spaceName,
      scheduledAt: command.scheduledAt,
      expectedMembers: command.expectedMembers,
      host: {
        nickname: command.host.nickname,
        pinHash,
        photoUrl: command.host.photoUrl,
      },
    });

    const session = await this.sessionService.createSessionForProfile(
      created.profile.id,
    );

    return {
      spaceId: created.spaceId,
      spaceName: created.spaceName,
      meeting: created.meeting,
      profile: created.profile,
      session,
    };
  }

  async getSpaceInfo(roomId: string): Promise<SpaceInvitationInfo> {
    const info = await this.spaceRepository.findSpaceInfoById(roomId);
    if (!info) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'SPACE_NOT_FOUND',
        '존재하지 않는 모임 공간입니다.',
      );
    }
    return info;
  }
}
