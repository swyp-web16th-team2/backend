import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { RedisService } from '../../redis/redis.service.js';
import { PinAttemptLimiter } from './pin-attempt.limiter.js';

describe('PinAttemptLimiter', () => {
  it('메모리 폴백에서 5회 실패까지는 통과시키고 6회차 검사 시 429 PIN_ATTEMPTS_EXCEEDED로 잠근다', async () => {
    const limiter = new PinAttemptLimiter({
      configured: false,
    } as unknown as RedisService);

    for (let i = 0; i < 5; i += 1) {
      await expect(
        limiter.assertNotLocked('space-1', 'profile-1'),
      ).resolves.toBeUndefined();
      await limiter.recordFailure('space-1', 'profile-1');
    }

    const err = await limiter
      .assertNotLocked('space-1', 'profile-1')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect((err as AppException).getResponse()).toEqual({
      code: 'PIN_ATTEMPTS_EXCEEDED',
      message: 'PIN 입력 시도 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.',
    });
    expect((err as AppException).retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // 다른 프로필이나 clearFailures 이후에는 잠기지 않아야 한다.
    await expect(
      limiter.assertNotLocked('space-1', 'profile-2'),
    ).resolves.toBeUndefined();

    await limiter.clearFailures('space-1', 'profile-1');
    await expect(
      limiter.assertNotLocked('space-1', 'profile-1'),
    ).resolves.toBeUndefined();
  });

  it('Redis가 설정된 경우 get/eval/del로 실패 횟수를 관리하고 실패 시 메모리로 폴백한다', async () => {
    const getMock = vi
      .fn()
      .mockResolvedValueOnce('4')
      .mockResolvedValueOnce('5')
      .mockRejectedValueOnce(new Error('redis down'));
    const pttlMock = vi.fn().mockResolvedValueOnce(42_000);
    const evalMock = vi.fn().mockResolvedValueOnce([5, 60_000]);
    const delMock = vi.fn().mockResolvedValueOnce(1);

    const limiter = new PinAttemptLimiter({
      configured: true,
      get: getMock,
      pttl: pttlMock,
      eval: evalMock,
      del: delMock,
    } as unknown as RedisService);

    await expect(
      limiter.assertNotLocked('space-1', 'profile-1'),
    ).resolves.toBeUndefined();

    await limiter.recordFailure('space-1', 'profile-1');
    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'pinattempt:space-1:profile-1',
      '60000',
    );

    const err = await limiter
      .assertNotLocked('space-1', 'profile-1')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).retryAfterSeconds).toBe(42);

    await limiter.clearFailures('space-1', 'profile-1');
    expect(delMock).toHaveBeenCalledWith('pinattempt:space-1:profile-1');

    // Redis get 실패 시에도 메모리 버킷으로 정상 폴백
    await expect(
      limiter.assertNotLocked('space-1', 'profile-2'),
    ).resolves.toBeUndefined();
  });
});
