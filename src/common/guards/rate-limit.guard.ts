import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  Optional,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { RedisService } from '../../redis/redis.service.js';
import { AppException } from '../exceptions/app.exception.js';

export interface RateLimitOptions {
  keyPrefix: string;
  limit: number;
  windowMs: number;
}

const RATE_LIMIT_OPTIONS_KEY = 'rate_limit_options';
const MAX_MEMORY_BUCKETS = 10_000;
const WARN_INTERVAL_MS = 60_000;

// INCR와 PEXPIRE를 한 번의 Lua 실행으로 묶어 키 만료가 누락되지 않게 한다.
const FIXED_WINDOW_LUA_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

interface MemoryBucket {
  count: number;
  resetAt: number;
}

export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_OPTIONS_KEY, options);

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);
  private readonly memoryBuckets = new Map<string, MemoryBucket>();
  private lastWarnAt = 0;

  constructor(
    @Inject(Reflector)
    private readonly reflector: Reflector,
    @Optional()
    @Inject(RedisService)
    private readonly redis?: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(
      RATE_LIMIT_OPTIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!options) {
      return true;
    }

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const key = `ratelimit:${options.keyPrefix}:${this.resolveClientIp(request)}`;
    const { count, ttlMs } = await this.incrementCounter(
      key,
      options.limit,
      options.windowMs,
    );

    response.setHeader('X-RateLimit-Limit', String(options.limit));
    response.setHeader(
      'X-RateLimit-Remaining',
      String(Math.max(0, options.limit - count)),
    );

    if (count > options.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil(ttlMs / 1000));
      response.setHeader('Retry-After', String(retryAfterSeconds));
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        'TOO_MANY_REQUESTS',
        '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
      );
    }

    return true;
  }

  clearMemoryBuckets(): void {
    this.memoryBuckets.clear();
  }

  private resolveClientIp(request: Request): string {
    const rawIp = request.ip || request.socket?.remoteAddress || 'unknown';
    return rawIp.startsWith('::ffff:') ? rawIp.slice(7) : rawIp;
  }

  private async incrementCounter(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<{ count: number; ttlMs: number }> {
    if (this.redis?.configured) {
      try {
        const result = await this.redis.eval(
          FIXED_WINDOW_LUA_SCRIPT,
          1,
          key,
          String(windowMs),
        );
        if (Array.isArray(result) && result.length >= 2) {
          const count = Number(result[0]);
          const ttlMs = Number(result[1]);
          if (Number.isFinite(count) && count > 0) {
            return {
              count,
              ttlMs: Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : windowMs,
            };
          }
        }
      } catch (error) {
        this.warnRedisFallback(error);
      }
    }

    return this.incrementMemoryCounter(key, limit, windowMs);
  }

  private incrementMemoryCounter(
    key: string,
    limit: number,
    windowMs: number,
  ): { count: number; ttlMs: number } {
    const now = Date.now();
    const existing = this.memoryBuckets.get(key);
    if (existing && existing.resetAt > now) {
      existing.count += 1;
      return {
        count: existing.count,
        ttlMs: existing.resetAt - now,
      };
    }

    if (this.memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
      this.pruneExpiredMemoryBuckets(now);
      if (this.memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
        return {
          count: limit + 1,
          ttlMs: windowMs,
        };
      }
    }

    const resetAt = now + windowMs;
    this.memoryBuckets.set(key, { count: 1, resetAt });
    return {
      count: 1,
      ttlMs: windowMs,
    };
  }

  private pruneExpiredMemoryBuckets(now: number): void {
    for (const [entryKey, bucket] of this.memoryBuckets) {
      if (bucket.resetAt <= now) {
        this.memoryBuckets.delete(entryKey);
      }
    }
  }

  private warnRedisFallback(error: unknown): void {
    const now = Date.now();
    if (now - this.lastWarnAt < WARN_INTERVAL_MS) {
      return;
    }
    this.lastWarnAt = now;
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(
      `Redis rate-limit fallback to memory: ${message} (logged at most every ${WARN_INTERVAL_MS / 1000}s)`,
    );
  }
}
