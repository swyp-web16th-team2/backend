import { Transactional } from '@nestjs-cls/transactional';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import { PinAttemptLimiter } from '../auth/pin-attempt.limiter.js';
import { hashPin, verifyPin } from '../auth/pin-hash.js';
import { SessionService } from '../auth/session.service.js';
import type {
  CreatedSpaceResult,
  CreateSpaceCommand,
  JoinSpaceCommand,
  LoginSpaceCommand,
  MemberAuthCandidate,
  SpaceInvitationInfo,
  SpaceProfilesResult,
} from './space.entity.js';
import { SpaceRepository } from './space.repository.js';

@Injectable()
export class SpaceService {
  constructor(
    private readonly spaceRepository: SpaceRepository,
    private readonly sessionService: SessionService,
    private readonly pinAttemptLimiter: PinAttemptLimiter,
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

  async listProfiles(roomId: string): Promise<SpaceProfilesResult> {
    const result = await this.spaceRepository.findProfilesBySpaceId(roomId);
    if (!result) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'SPACE_NOT_FOUND',
        '존재하지 않는 모임 공간입니다.',
      );
    }
    return result;
  }

  async joinSpace(command: JoinSpaceCommand): Promise<CreatedSpaceResult> {
    const pinHash = await hashPin(command.pin);
    return this.persistJoinedMember(command, pinHash);
  }

  @Transactional()
  async persistJoinedMember(
    command: JoinSpaceCommand,
    pinHash: string,
  ): Promise<CreatedSpaceResult> {
    const created = await this.spaceRepository.lockSpaceAndJoinMember({
      roomId: command.roomId,
      nickname: command.nickname,
      pinHash,
      photoUrl: command.photoUrl,
    });

    if (command.previousSessionToken) {
      await this.sessionService.revokeByRawToken(command.previousSessionToken);
    }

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

  async loginToSpace(command: LoginSpaceCommand): Promise<CreatedSpaceResult> {
    await this.pinAttemptLimiter.assertNotLocked(
      command.roomId,
      command.profileId,
    );

    const lookup = await this.spaceRepository.findMemberAuthById(
      command.roomId,
      command.profileId,
    );
    if (!lookup.spaceFound) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'SPACE_NOT_FOUND',
        '존재하지 않는 모임 공간입니다.',
      );
    }

    if (!lookup.member) {
      await this.pinAttemptLimiter.recordFailure(
        command.roomId,
        command.profileId,
      );
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'INVALID_PIN',
        '프로필 또는 PIN이 올바르지 않습니다.',
      );
    }

    const matched = await verifyPin(command.pin, lookup.member.pinHash);
    if (!matched) {
      await this.pinAttemptLimiter.recordFailure(
        command.roomId,
        command.profileId,
      );
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'INVALID_PIN',
        '프로필 또는 PIN이 올바르지 않습니다.',
      );
    }

    await this.pinAttemptLimiter.clearFailures(
      command.roomId,
      command.profileId,
    );

    return this.issueMemberLoginSession(
      lookup.member,
      command.previousSessionToken,
    );
  }

  @Transactional()
  async issueMemberLoginSession(
    member: MemberAuthCandidate,
    previousSessionToken?: string,
  ): Promise<CreatedSpaceResult> {
    if (previousSessionToken) {
      await this.sessionService.revokeByRawToken(previousSessionToken);
    }

    const session = await this.sessionService.createSessionForProfile(
      member.id,
    );

    return {
      spaceId: member.spaceId,
      spaceName: member.spaceName,
      meeting: member.meeting,
      profile: {
        id: member.id,
        nickname: member.nickname,
        photoUrl: member.photoUrl,
        isHost: member.isHost,
      },
      session,
    };
  }
}
