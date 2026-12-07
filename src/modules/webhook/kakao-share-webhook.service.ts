import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../../redis/redis.service.js';
import { SpaceShareService } from '../space/space-share.service.js';
import { KakaoShareGateway } from './kakao-share.gateway.js';
import type {
  HandleKakaoShareWebhookCommand,
  HandleKakaoShareWebhookResult,
} from './kakao-share-webhook.entity.js';

const RESOURCE_DEDUP_TTL_SECONDS = 86_400;
const RESOURCE_DEDUP_TIMEOUT_MS = 300;
const RESOURCE_DEDUP_PREFIX = 'kakao:webhook:resource:';

@Injectable()
export class KakaoShareWebhookService {
  private readonly logger = new Logger(KakaoShareWebhookService.name);

  constructor(
    private readonly spaceShareService: SpaceShareService,
    private readonly kakaoShareGateway: KakaoShareGateway,
    private readonly redisService: RedisService,
  ) {}

  async handleShareWebhook(
    command: HandleKakaoShareWebhookCommand,
  ): Promise<HandleKakaoShareWebhookResult> {
    const resourceId = command.resourceId?.trim();
    const chatType = command.chatType ?? null;

    if (resourceId && (await this.hasProcessedResource(resourceId))) {
      return {
        duplicate: true,
        spaceId: command.spaceId,
        meetingId: null,
        sharedAt: null,
        votingAutoStartAt: null,
        chatType,
      };
    }

    // 선택지 A: 웹훅에는 세션 정보가 없으므로 COLLECTING 최초 공유 시 sharedAt을 1회 기록한다.
    // 일시 오류 시 카카오 재시도가 막히지 않도록 중복 키는 recordShare 성공 후에만 기록한다.
    const recorded = await this.spaceShareService.recordShare({
      spaceId: command.spaceId,
      isHost: true,
    });

    let claimedResourceKey = false;
    if (resourceId) {
      const claimStatus = await this.claimResourceKey(resourceId);
      if (claimStatus === 'already_claimed') {
        return {
          duplicate: true,
          spaceId: command.spaceId,
          meetingId: null,
          sharedAt: null,
          votingAutoStartAt: null,
          chatType,
        };
      }
      claimedResourceKey = claimStatus === 'claimed';
    }

    try {
      await this.kakaoShareGateway.emitShareSuccess({
        spaceId: recorded.spaceId,
        meetingId: recorded.meetingId,
        sharedAt: recorded.sharedAt ? recorded.sharedAt.toISOString() : null,
        votingAutoStartAt: recorded.votingAutoStartAt
          ? recorded.votingAutoStartAt.toISOString()
          : null,
        chatType,
      });
    } catch (error) {
      if (resourceId && claimedResourceKey) {
        await this.releaseResourceKey(resourceId);
      }
      throw error;
    }

    return {
      duplicate: false,
      spaceId: recorded.spaceId,
      meetingId: recorded.meetingId,
      sharedAt: recorded.sharedAt,
      votingAutoStartAt: recorded.votingAutoStartAt,
      chatType,
    };
  }

  private async hasProcessedResource(resourceId: string): Promise<boolean> {
    const exists = await this.withRedisTimeout(
      '조회',
      this.redisService.exists(`${RESOURCE_DEDUP_PREFIX}${resourceId}`),
    );
    return typeof exists === 'number' && exists > 0;
  }

  private async claimResourceKey(
    resourceId: string,
  ): Promise<'claimed' | 'already_claimed' | 'skipped'> {
    const result = await this.withRedisTimeout(
      '저장',
      this.redisService.set(
        `${RESOURCE_DEDUP_PREFIX}${resourceId}`,
        '1',
        'EX',
        RESOURCE_DEDUP_TTL_SECONDS,
        'NX',
      ),
    );
    if (result === 'OK') {
      return 'claimed';
    }
    if (result === null) {
      return 'already_claimed';
    }
    return 'skipped';
  }

  private async releaseResourceKey(resourceId: string): Promise<void> {
    await this.withRedisTimeout(
      '삭제',
      this.redisService.del(`${RESOURCE_DEDUP_PREFIX}${resourceId}`),
    );
  }

  private async withRedisTimeout<T>(
    actionLabel: string,
    operation: Promise<T> | undefined,
  ): Promise<T | undefined> {
    if (
      !operation ||
      !this.redisService.configured ||
      this.redisService.status !== 'ready'
    ) {
      return undefined;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const outcome = await Promise.race([
        operation.then((value) => ({ timedOut: false as const, value })),
        new Promise<{ timedOut: true }>((resolve) => {
          timer = setTimeout(
            () => resolve({ timedOut: true }),
            RESOURCE_DEDUP_TIMEOUT_MS,
          );
        }),
      ]);

      if (outcome.timedOut) {
        this.logger.warn(
          `Redis 웹훅 중복 키 ${actionLabel} 시간 초과(fail-open)`,
        );
        return undefined;
      }

      return outcome.value;
    } catch (error) {
      this.logger.warn(
        `Redis 웹훅 중복 키 ${actionLabel} 실패(fail-open): ${error instanceof Error ? error.message : String(error)}`,
      );
      return undefined;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}
