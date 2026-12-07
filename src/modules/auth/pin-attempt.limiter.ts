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

const PIN_FAILURE_LUA_SCRIPT = `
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

  async assertNotLocked(spaceId: string, profileId: string): Promise<void> {
    const key = this.buildKey(spaceId, profileId);
    const state = await this.readState(key);
    if (state.count >= MAX_PIN_ATTEMPTS) {
      const retryAfterSeconds = Math.max(1, Math.ceil(state.ttlMs / 1000));
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        'PIN_ATTEMPTS_EXCEEDED',
        'PIN 입력 시도 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.',
        undefined,
        { retryAfterSeconds },
      );
    }
  }

  async recordFailure(spaceId: string, profileId: string): Promise<void> {
    const key = this.buildKey(spaceId, profileId);
    if (this.redis?.configured) {
      try {
        await this.redis.eval(
          PIN_FAILURE_LUA_SCRIPT,
          1,
          key,
          String(PIN_LOCK_WINDOW_MS),
        );
        return;
      } catch (error) {
        this.warnRedisFallback(error);
      }
    }

    this.recordMemoryFailure(key);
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

  private async readState(
    key: string,
  ): Promise<{ count: number; ttlMs: number }> {
    if (this.redis?.configured) {
      try {
        const rawCount = await this.redis.get(key);
        if (rawCount === null) {
          return { count: 0, ttlMs: 0 };
        }
        const count = Number(rawCount);
        if (!Number.isFinite(count) || count <= 0) {
          return { count: 0, ttlMs: 0 };
        }
        if (count < MAX_PIN_ATTEMPTS) {
          return { count, ttlMs: 0 };
        }
        const pttl = await this.redis.pttl(key);
        const ttlMs = pttl > 0 ? pttl : PIN_LOCK_WINDOW_MS;
        return { count, ttlMs };
      } catch (error) {
        this.warnRedisFallback(error);
      }
    }

    return this.readMemoryState(key);
  }

  private readMemoryState(key: string): { count: number; ttlMs: number } {
    const now = Date.now();
    const existing = this.memoryBuckets.get(key);
    if (!existing) {
      if (this.memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
        this.pruneExpiredMemoryBuckets(now);
        if (this.memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
          return { count: MAX_PIN_ATTEMPTS, ttlMs: PIN_LOCK_WINDOW_MS };
        }
      }
      return { count: 0, ttlMs: 0 };
    }

    if (existing.resetAt <= now) {
      this.memoryBuckets.delete(key);
      return { count: 0, ttlMs: 0 };
    }

    return {
      count: existing.count,
      ttlMs: existing.resetAt - now,
    };
  }

  private recordMemoryFailure(key: string): void {
    const now = Date.now();
    const existing = this.memoryBuckets.get(key);
    if (existing && existing.resetAt > now) {
      existing.count += 1;
      return;
    }

    if (this.memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
      this.pruneExpiredMemoryBuckets(now);
      if (this.memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
        return;
      }
    }

    this.memoryBuckets.set(key, {
      count: 1,
      resetAt: now + PIN_LOCK_WINDOW_MS,
    });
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
      `Redis PIN attempt fallback to memory: ${message} (logged at most every ${WARN_INTERVAL_MS / 1000}s)`,
    );
  }
}
