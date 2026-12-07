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
    if (resourceId && (await this.isDuplicateResource(resourceId))) {
      return {
        duplicate: true,
        spaceId: command.spaceId,
        meetingId: null,
        sharedAt: null,
        votingAutoStartAt: null,
        chatType: command.chatType ?? null,
      };
    }

    // 선택지 A: 웹훅에는 세션 정보가 없으므로 COLLECTING 최초 공유 시 sharedAt을 1회 기록한다.
    const recorded = await this.spaceShareService.recordShare({
      spaceId: command.spaceId,
      isHost: true,
    });

    const chatType = command.chatType ?? null;
    await this.kakaoShareGateway.emitShareSuccess({
      spaceId: recorded.spaceId,
      meetingId: recorded.meetingId,
      sharedAt: recorded.sharedAt ? recorded.sharedAt.toISOString() : null,
      votingAutoStartAt: recorded.votingAutoStartAt
        ? recorded.votingAutoStartAt.toISOString()
        : null,
      chatType,
    });

    return {
      duplicate: false,
      spaceId: recorded.spaceId,
      meetingId: recorded.meetingId,
      sharedAt: recorded.sharedAt,
      votingAutoStartAt: recorded.votingAutoStartAt,
      chatType,
    };
  }

  private async isDuplicateResource(resourceId: string): Promise<boolean> {
    if (!this.redisService.configured || this.redisService.status !== 'ready') {
      return false;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        this.redisService.set(
          `${RESOURCE_DEDUP_PREFIX}${resourceId}`,
          '1',
          'EX',
          RESOURCE_DEDUP_TTL_SECONDS,
          'NX',
        ),
        new Promise<'TIMEOUT'>((resolve) => {
          timer = setTimeout(
            () => resolve('TIMEOUT'),
            RESOURCE_DEDUP_TIMEOUT_MS,
          );
        }),
      ]);

      if (result === 'TIMEOUT') {
        this.logger.warn('Redis 웹훅 중복 확인 시간 초과(fail-open)');
        return false;
      }

      return result === null;
    } catch (error) {
      this.logger.warn(
        `Redis 웹훅 중복 확인 실패(fail-open): ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}
