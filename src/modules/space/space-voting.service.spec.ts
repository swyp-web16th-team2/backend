import { KakaoLocalClient } from '../place/kakao-local.client.js';
import type { SpaceCollectingGateway } from './space-collecting.gateway.js';
import type { SpaceVotingRepository } from './space-voting.repository.js';
import { SpaceVotingService } from './space-voting.service.js';

describe('자동 투표 시작·마감 주기', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('요청 없이 30초 후 작업을 시작하고 서버 종료 후 다시 실행하지 않는다', async () => {
    vi.useFakeTimers();
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
    const findAutoStartMeetings = vi.fn().mockResolvedValue([]);
    const findAutoCloseMeetings = vi.fn().mockResolvedValue([]);
    const service = new SpaceVotingService(
      {
        findAutoStartMeetings,
        findAutoCloseMeetings,
      } as unknown as SpaceVotingRepository,
      {} as SpaceCollectingGateway,
      new KakaoLocalClient(),
    );

    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(findAutoStartMeetings).not.toHaveBeenCalled();
    expect(findAutoCloseMeetings).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(findAutoStartMeetings).toHaveBeenCalledTimes(1);
    expect(findAutoCloseMeetings).toHaveBeenCalledTimes(1);

    await service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(findAutoStartMeetings).toHaveBeenCalledTimes(1);
    expect(findAutoCloseMeetings).toHaveBeenCalledTimes(1);
  });
});
