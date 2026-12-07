import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import { RedisService } from '../../redis/redis.service.js';

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_WINDOW_MS = 60_000;
const MAX_MEMORY_BUCKETS = 10_000;
const WARN_INTERVAL_MS = 60_000;

// 확인과 카운트 증가를 한 번의 Lua 실행으로 묶어 동시 추측 레이스를 막고,
// 최대 횟수에 도달한 시점에 잠금 만료 시간을 새로 고정해 온전한 잠금 구간을 보장한다.
const PIN_CONSUME_ATTEMPT_LUA_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
local windowMs = tonumber(ARGV[1])
local maxAttempts = tonumber(ARGV[2])
if current == 1 or current == maxAttempts then
  redis.call('PEXPIRE', KEYS[1], windowMs)
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], windowMs)
  ttl = windowMs
end
return { current, ttl }
`;

interface MemoryAttemptBucket {
  count: number;
  resetAt: number;
}

@Injectable()
export class PinAttemptLimiter {
  private readonly logger = new Logger(PinAttemptLimiter.name);
  private readonly memoryBuckets = new Map<string, MemoryAttemptBucket>();
  private lastWarnAt = 0;

  constructor(
    @Optional()
    @Inject(RedisService)
    private readonly redis?: RedisService,
  ) {}

  async consumeAttempt(spaceId: string, profileId: string): Promise<void> {
    const key = this.buildKey(spaceId, profileId);
    const { count, ttlMs } = await this.incrementAttempt(key);
    if (count > MAX_PIN_ATTEMPTS) {
      const retryAfterSeconds = Math.max(1, Math.ceil(ttlMs / 1000));
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        'PIN_ATTEMPTS_EXCEEDED',
        'PIN 입력 시도 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.',
        undefined,
        { retryAfterSeconds },
      );
    }
  }

  async clearFailures(spaceId: string, profileId: string): Promise<void> {
    const key = this.buildKey(spaceId, profileId);
    this.memoryBuckets.delete(key);
    if (this.redis?.configured) {
      try {
        await this.redis.del(key);
      } catch (error) {
        this.warnRedisFallback(error);
      }
    }
  }

  clearMemoryBuckets(): void {
    this.memoryBuckets.clear();
  }

  private buildKey(spaceId: string, profileId: string): string {
    return `pinattempt:${spaceId}:${profileId}`;
  }

  private async incrementAttempt(
    key: string,
  ): Promise<{ count: number; ttlMs: number }> {
    if (this.redis?.configured) {
      try {
        const result = await this.redis.eval(
          PIN_CONSUME_ATTEMPT_LUA_SCRIPT,
          1,
          key,
          String(PIN_LOCK_WINDOW_MS),
          String(MAX_PIN_ATTEMPTS),
        );
        if (Array.isArray(result) && result.length >= 2) {
          const count = Number(result[0]);
          const ttlMs = Number(result[1]);
          if (Number.isFinite(count) && count > 0) {
            return {
              count,
              ttlMs:
                Number.isFinite(ttlMs) && ttlMs > 0
                  ? ttlMs
                  : PIN_LOCK_WINDOW_MS,
            };
          }
        }
      } catch (error) {
        this.warnRedisFallback(error);
      }
    }

    return this.incrementMemoryAttempt(key);
  }

  private incrementMemoryAttempt(key: string): {
    count: number;
    ttlMs: number;
  } {
    const now = Date.now();
    const existing = this.memoryBuckets.get(key);
    if (existing && existing.resetAt > now) {
      existing.count += 1;
      if (existing.count === MAX_PIN_ATTEMPTS) {
        existing.resetAt = now + PIN_LOCK_WINDOW_MS;
      }
      // LRU 순서를 유지해 새 키 유입 시 가장 오래 사용되지 않은 버킷부터 축출한다.
      this.memoryBuckets.delete(key);
      this.memoryBuckets.set(key, existing);
      return {
        count: existing.count,
        ttlMs: Math.max(1, existing.resetAt - now),
      };
    }

    if (existing) {
      this.memoryBuckets.delete(key);
    }

    if (this.memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
      this.pruneMemoryBuckets(now);
    }

    const resetAt = now + PIN_LOCK_WINDOW_MS;
    this.memoryBuckets.set(key, { count: 1, resetAt });
    return {
      count: 1,
      ttlMs: PIN_LOCK_WINDOW_MS,
    };
  }

  private pruneMemoryBuckets(now: number): void {
    for (const [entryKey, bucket] of this.memoryBuckets) {
      if (bucket.resetAt <= now) {
        this.memoryBuckets.delete(entryKey);
      }
    }
    while (this.memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
      const oldestKey = this.memoryBuckets.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.memoryBuckets.delete(oldestKey);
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
      `Redis PIN attempt fallback to memory: ${message} (logged at most every ${WARN_INTERVAL_MS / 1000}s)`,
    );
  }
}
