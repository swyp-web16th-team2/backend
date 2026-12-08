import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  SpaceInputMember,
  SpaceInputsSnapshot,
} from './space-inputs.entity.js';
import type { SpaceInputsRepository } from './space-inputs.repository.js';
import { SpaceInputsService } from './space-inputs.service.js';

const member = (
  profileId: string,
  isHost: boolean,
  completedAt: string,
): SpaceInputMember => ({
  profileId,
  nickname: profileId,
  photoUrl: null,
  isHost,
  startingPointName: '강남역',
  completedAt: new Date(completedAt),
});

const snapshot = (members: SpaceInputMember[]): SpaceInputsSnapshot => ({
  spaceId: 's1',
  meetingId: 'm1',
  meetingStatus: 'COLLECTING',
  expectedMembers: 4,
  currentMembers: 3,
  createdAt: new Date('2026-12-07T00:00:00.000Z'),
  sharedAt: null,
  members,
});

function serviceWith(result: SpaceInputsSnapshot | null) {
  const repo = {
    findLatestSnapshot: vi.fn().mockResolvedValue(result),
  } as unknown as SpaceInputsRepository;
  return new SpaceInputsService(repo);
}

describe('SpaceInputsService', () => {
  it('모임이 없으면 404 MEETING_NOT_FOUND', async () => {
    const err = await serviceWith(null)
      .getInputs('s1')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'MEETING_NOT_FOUND',
    });
  });

  it('모임장 우선, 이후 완료 시각·id 오름차순으로 정렬한다', async () => {
    const r = await serviceWith(
      snapshot([
        member('c', false, '2026-12-07T01:00:00.000Z'),
        member('b', false, '2026-12-07T01:00:00.000Z'),
        member('a', false, '2026-12-07T00:30:00.000Z'),
        member('h', true, '2026-12-07T02:00:00.000Z'),
      ]),
    ).getInputs('s1');
    expect(r.members.map((m) => m.profileId)).toEqual(['h', 'a', 'b', 'c']);
    expect(r.completedMembers).toBe(4);
  });

  it('완료 멤버가 2명 이상일 때만 canStartVoting', async () => {
    const one = await serviceWith(
      snapshot([member('h', true, '2026-12-07T01:00:00.000Z')]),
    ).getInputs('s1');
    expect(one.canStartVoting).toBe(false);

    const two = await serviceWith(
      snapshot([
        member('h', true, '2026-12-07T01:00:00.000Z'),
        member('a', false, '2026-12-07T02:00:00.000Z'),
      ]),
    ).getInputs('s1');
    expect(two.canStartVoting).toBe(true);
  });
});
