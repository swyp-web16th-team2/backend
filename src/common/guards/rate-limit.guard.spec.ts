import { type ExecutionContext, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { vi } from 'vitest';
import type { RedisService } from '../../redis/redis.service.js';
import { AppException } from '../exceptions/app.exception.js';
import {
  RateLimit,
  RateLimitGuard,
  type RateLimitOptions,
} from './rate-limit.guard.js';

function createHttpContext(options?: { ip?: string; remoteAddress?: string }): {
  context: ExecutionContext;
  headers: Record<string, string>;
} {
  const headers: Record<string, string> = {};
  const handler = () => {};
  class DummyController {}

  const request = {
    ip: options?.ip,
    socket: {
      remoteAddress: options?.remoteAddress,
    },
  };
  const response = {
    setHeader: vi.fn((name: string, value: string) => {
      headers[name] = value;
    }),
  };

  const context = {
    getHandler: () => handler,
    getClass: () => DummyController,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;

  return { context, headers };
}

function createReflector(metadata?: RateLimitOptions): Reflector {
  return {
    getAllAndOverride: vi.fn().mockReturnValue(metadata),
  } as unknown as Reflector;
}

describe('RateLimitGuard', () => {
  it('RateLimit 데코레이터 메타데이터가 없으면 통과시킨다', async () => {
    const guard = new RateLimitGuard(createReflector(undefined));
    const { context } = createHttpContext({ ip: '1.2.3.4' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('Redis가 설정되지 않으면 메모리 버킷으로 IP별 횟수를 제한하고 초과 시 429와 Retry-After를 반환한다', async () => {
    const guard = new RateLimitGuard(
      createReflector({
        keyPrefix: 'space-create',
        limit: 2,
        windowMs: 60_000,
      }),
      { configured: false } as unknown as RedisService,
    );

    const req1 = createHttpContext({ ip: '203.0.113.10' });
    const req2 = createHttpContext({ ip: '203.0.113.10' });
    const req3 = createHttpContext({ ip: '203.0.113.10' });
    const otherIpReq = createHttpContext({ ip: '203.0.113.11' });

    await expect(guard.canActivate(req1.context)).resolves.toBe(true);
    expect(req1.headers['X-RateLimit-Limit']).toBe('2');
    expect(req1.headers['X-RateLimit-Remaining']).toBe('1');

    await expect(guard.canActivate(req2.context)).resolves.toBe(true);
    expect(req2.headers['X-RateLimit-Remaining']).toBe('0');

    const err = await guard.canActivate(req3.context).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect((err as AppException).getResponse()).toEqual({
      code: 'TOO_MANY_REQUESTS',
      message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    });
    expect(Number(req3.headers['Retry-After'])).toBeGreaterThanOrEqual(1);

    await expect(guard.canActivate(otherIpReq.context)).resolves.toBe(true);
  });

  it('Redis가 설정된 경우 원자적 Lua eval로 카운팅하고 초과 시 429를 반환한다', async () => {
    const evalMock = vi
      .fn()
      .mockResolvedValueOnce([1, 60_000])
      .mockResolvedValueOnce([3, 45_000]);
    const guard = new RateLimitGuard(
      createReflector({
        keyPrefix: 'space-create',
        limit: 2,
        windowMs: 60_000,
      }),
      { configured: true, eval: evalMock } as unknown as RedisService,
    );

    const ok = createHttpContext({ ip: '::ffff:198.51.100.5' });
    await expect(guard.canActivate(ok.context)).resolves.toBe(true);
    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'ratelimit:space-create:198.51.100.5',
      '60000',
    );
    expect(ok.headers['X-RateLimit-Remaining']).toBe('1');

    const blocked = createHttpContext({ ip: '::ffff:198.51.100.5' });
    const err = await guard
      .canActivate(blocked.context)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(blocked.headers['Retry-After']).toBe('45');
  });

  it('Redis 호출이 실패하면 메모리 버킷으로 폴백해 계속 제한을 적용한다', async () => {
    const evalMock = vi.fn().mockRejectedValue(new Error('redis down'));
    const guard = new RateLimitGuard(
      createReflector({
        keyPrefix: 'space-create',
        limit: 1,
        windowMs: 60_000,
      }),
      { configured: true, eval: evalMock } as unknown as RedisService,
    );

    await expect(
      guard.canActivate(createHttpContext({ ip: '198.51.100.9' }).context),
    ).resolves.toBe(true);

    const err = await guard
      .canActivate(createHttpContext({ ip: '198.51.100.9' }).context)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
  });

  it('메모리 버킷이 가득 차면 기존 활성 버킷을 비우지 않고 새 키를 429로 거부한다', async () => {
    const guard = new RateLimitGuard(
      createReflector({
        keyPrefix: 'space-create',
        limit: 1,
        windowMs: 60_000,
      }),
      { configured: false } as unknown as RedisService,
    );

    await expect(
      guard.canActivate(createHttpContext({ ip: '198.51.100.1' }).context),
    ).resolves.toBe(true);
    await expect(
      guard
        .canActivate(createHttpContext({ ip: '198.51.100.1' }).context)
        .catch((e: unknown) => e),
    ).resolves.toBeInstanceOf(AppException);

    // 나머지 버킷 슬롯(총 10,000개)을 서로 다른 IP로 채운다.
    for (let i = 2; i <= 10_000; i += 1) {
      await expect(
        guard.canActivate(
          createHttpContext({ ip: `10.0.${i >> 8}.${i & 255}` }).context,
        ),
      ).resolves.toBe(true);
    }

    // 맵이 포화 상태여도 새 IP는 거부되고, 기존 제한된 IP('198.51.100.1')의 버킷도 초기화되지 않는다.
    const overflowErr = await guard
      .canActivate(createHttpContext({ ip: '203.0.113.99' }).context)
      .catch((e: unknown) => e);
    expect(overflowErr).toBeInstanceOf(AppException);
    expect((overflowErr as AppException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );

    const existingBlockedErr = await guard
      .canActivate(createHttpContext({ ip: '198.51.100.1' }).context)
      .catch((e: unknown) => e);
    expect(existingBlockedErr).toBeInstanceOf(AppException);
    expect((existingBlockedErr as AppException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
  });

  it('RateLimit 데코레이터는 클래스/메서드에 메타데이터를 설정한다', () => {
    class Sample {
      @RateLimit({ keyPrefix: 'sample', limit: 5, windowMs: 10_000 })
      handle(this: void): void {}
    }
    const reflector = new Reflector();
    const guard = new RateLimitGuard(reflector);
    expect(guard).toBeDefined();
    const metadata = reflector.get<RateLimitOptions>(
      'rate_limit_options',
      Sample.prototype.handle,
    );
    expect(metadata).toEqual({
      keyPrefix: 'sample',
      limit: 5,
      windowMs: 10_000,
    });
  });
});
