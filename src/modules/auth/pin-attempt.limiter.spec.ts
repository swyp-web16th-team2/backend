import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { RedisService } from '../../redis/redis.service.js';
import { PinAttemptLimiter } from './pin-attempt.limiter.js';

describe('PinAttemptLimiter', () => {
  it('메모리 폴백에서 5회 시도까지는 통과시키고 6회차부터 429 PIN_ATTEMPTS_EXCEEDED로 잠근다', async () => {
    const limiter = new PinAttemptLimiter({
      configured: false,
    } as unknown as RedisService);

    for (let i = 0; i < 5; i += 1) {
      await expect(
        limiter.consumeAttempt('space-1', 'profile-1'),
      ).resolves.toBeUndefined();
    }

    const err = await limiter
      .consumeAttempt('space-1', 'profile-1')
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
      limiter.consumeAttempt('space-1', 'profile-2'),
    ).resolves.toBeUndefined();

    await limiter.clearFailures('space-1', 'profile-1');
    await expect(
      limiter.consumeAttempt('space-1', 'profile-1'),
    ).resolves.toBeUndefined();
  });

  it('메모리 버킷이 가득 차면 가장 오래된 항목을 비워 새 정상 사용자가 429에 잠기지 않는다', async () => {
    const limiter = new PinAttemptLimiter({
      configured: false,
    } as unknown as RedisService);

    for (let i = 0; i < 10_000; i += 1) {
      await expect(
        limiter.consumeAttempt('space-fill', `profile-${i}`),
      ).resolves.toBeUndefined();
    }

    // 새 정상 프로필은 잠기지 않고 1회차로 정상 카운트돼야 한다.
    await expect(
      limiter.consumeAttempt('space-new', 'unseen-profile'),
    ).resolves.toBeUndefined();
  });

  it('Redis가 설정된 경우 원자적 Lua eval로 시도를 예약/검증하고 실패 시 메모리로 폴백한다', async () => {
    const evalMock = vi
      .fn()
      .mockResolvedValueOnce([5, 60_000])
      .mockResolvedValueOnce([6, 42_000])
      .mockRejectedValueOnce(new Error('redis down'));
    const delMock = vi.fn().mockResolvedValueOnce(1);

    const limiter = new PinAttemptLimiter({
      configured: true,
      eval: evalMock,
      del: delMock,
    } as unknown as RedisService);

    await expect(
      limiter.consumeAttempt('space-1', 'profile-1'),
    ).resolves.toBeUndefined();
    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'pinattempt:space-1:profile-1',
      '60000',
      '5',
    );

    const err = await limiter
      .consumeAttempt('space-1', 'profile-1')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).retryAfterSeconds).toBe(42);

    await limiter.clearFailures('space-1', 'profile-1');
    expect(delMock).toHaveBeenCalledWith('pinattempt:space-1:profile-1');

    // Redis eval 실패 시에도 메모리 폴백으로 정상 동작
    await expect(
      limiter.consumeAttempt('space-1', 'profile-2'),
    ).resolves.toBeUndefined();
  });
});
