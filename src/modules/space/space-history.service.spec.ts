import { vi } from 'vitest';
import type { SpaceHistoryResult } from './space-history.entity.js';
import {
  computeOneYearCutoff,
  type SpaceHistoryRepository,
} from './space-history.repository.js';
import { SpaceHistoryService } from './space-history.service.js';

describe('SpaceHistoryService', () => {
  it('computeOneYearCutoff는 UTC 기준 정확히 1년 전 시각을 계산한다', () => {
    const cutoff = computeOneYearCutoff(new Date('2026-12-07T05:00:00.000Z'));
    expect(cutoff.toISOString()).toBe('2025-12-07T05:00:00.000Z');
  });

  it('getHistory는 repository.findHistoryBySpaceId에 위임해 결과를 반환한다', async () => {
    const expected: SpaceHistoryResult = {
      spaceId: 'space-1',
      items: [
        {
          meetingId: 'meeting-1',
          name: '돼지꿀꿀모여라',
          scheduledAt: new Date('2026-11-02T11:30:00.000Z'),
          endedAt: new Date('2026-11-03T00:00:00.000Z'),
          expectedMembers: 3,
          participantCount: 3,
          confirmedPlace: {
            name: '서울숲',
            address: '서울 성동구 뚝섬로 273',
            latitude: 37.5444,
            longitude: 127.0374,
          },
        },
      ],
    };

    const findHistoryBySpaceId = vi.fn().mockResolvedValue(expected);
    const repo = {
      findHistoryBySpaceId,
    } as unknown as SpaceHistoryRepository;

    const service = new SpaceHistoryService(repo);
    const result = await service.getHistory('space-1');

    expect(result).toEqual(expected);
    expect(findHistoryBySpaceId).toHaveBeenCalledWith('space-1');
  });
});
