import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import {
  MIN_MEMBERS_TO_START_VOTING,
  type SpaceInputsSnapshot,
} from './space-inputs.entity.js';
import { SpaceInputsRepository } from './space-inputs.repository.js';

export type SpaceInputsResult = SpaceInputsSnapshot & {
  completedMembers: number;
  canStartVoting: boolean;
};

@Injectable()
export class SpaceInputsService {
  constructor(private readonly repository: SpaceInputsRepository) {}

  async getInputs(spaceId: string): Promise<SpaceInputsResult> {
    const snapshot = await this.repository.findLatestSnapshot(spaceId);
    if (!snapshot) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'MEETING_NOT_FOUND',
        '모임 정보를 찾을 수 없습니다.',
      );
    }
    // 모임장 우선, 그다음 완료 시각 → id 오름차순
    const members = [...snapshot.members].sort(
      (a, b) =>
        Number(b.isHost) - Number(a.isHost) ||
        a.completedAt.getTime() - b.completedAt.getTime() ||
        a.profileId.localeCompare(b.profileId),
    );
    return {
      ...snapshot,
      members,
      completedMembers: members.length,
      canStartVoting: members.length >= MIN_MEMBERS_TO_START_VOTING,
    };
  }
}
