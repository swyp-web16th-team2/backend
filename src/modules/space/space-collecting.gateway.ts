import {
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Redis } from 'ioredis';
import type { Server, Socket } from 'socket.io';
import { RedisService } from '../../redis/redis.service.js';
import { roomIdParamSchema } from './dto/create-space.request.dto.js';
import {
  COLLECTING_REDIS_CHANNEL,
  COLLECTING_SOCKET_EVENTS,
  type CollectingTrigger,
  type CollectingUpdatedPayload,
  collectingRoomName,
} from './space-collecting.entity.js';
import { SpaceShareService } from './space-share.service.js';

export interface SubscribeCollectingAck {
  subscribed: boolean;
  spaceId?: string;
}

/**
 * 취향 수집 대기 화면용 게이트웨이.
 * swyp_session 쿠키는 Path=/api 전용이라 소켓 핸드셰이크에 실리지 않으므로
 * 개인화 정보 없이 집계 수치만 푸시하고, 상세는 클라이언트가 GET /inputs로 재조회한다.
 */
@WebSocketGateway()
export class SpaceCollectingGateway implements OnModuleInit, OnModuleDestroy {
  @WebSocketServer()
  server?: Server;

  private readonly logger = new Logger(SpaceCollectingGateway.name);
  private subscriber: Redis | null = null;
  private subscriberReady = false;

  constructor(
    private readonly redisService: RedisService,
    private readonly spaceShareService: SpaceShareService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.redisService.configured) {
      return;
    }

    const subscriber = this.redisService.duplicate();
    this.subscriber = subscriber;

    subscriber.on('error', (error: Error) => {
      this.logger.warn(`Redis Pub/Sub 구독 오류(로컬 폴백): ${error.message}`);
    });
    subscriber.on('close', () => {
      this.subscriberReady = false;
    });
    subscriber.on('end', () => {
      this.subscriberReady = false;
    });
    subscriber.on('ready', () => {
      this.subscriberReady = true;
    });
    subscriber.on('message', (channel: string, rawMessage: string) => {
      if (channel !== COLLECTING_REDIS_CHANNEL) {
        return;
      }
      try {
        const payload = JSON.parse(rawMessage) as CollectingUpdatedPayload;
        if (typeof payload?.spaceId === 'string') {
          this.emitLocal(payload);
        }
      } catch (error) {
        this.logger.warn(
          `Redis Pub/Sub 메시지 파싱 실패: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });

    try {
      await subscriber.connect();
      await subscriber.subscribe(COLLECTING_REDIS_CHANNEL);
      this.subscriberReady = true;
    } catch (error) {
      this.subscriberReady = false;
      this.logger.warn(
        `Redis Pub/Sub 초기화 실패(로컬 emit 폴백 유지): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  onModuleDestroy(): void {
    this.subscriberReady = false;
    if (this.subscriber) {
      this.subscriber.disconnect();
      this.subscriber = null;
    }
  }

  @SubscribeMessage(COLLECTING_SOCKET_EVENTS.SUBSCRIBE)
  async handleSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<SubscribeCollectingAck> {
    const parsed = roomIdParamSchema.safeParse(payload);
    if (!parsed.success) {
      return { subscribed: false };
    }

    const spaceId = parsed.data;
    if (!(await this.spaceShareService.hasSpace(spaceId))) {
      return { subscribed: false };
    }

    await client.join(collectingRoomName(spaceId));
    return { subscribed: true, spaceId };
  }

  /**
   * DB 트랜잭션 커밋 이후에 호출한다. 푸시 실패가 이미 커밋된 요청을 실패시키지 않도록 예외는 삼킨다.
   */
  async publishUpdated(
    spaceId: string,
    trigger: CollectingTrigger,
  ): Promise<void> {
    try {
      const snapshot =
        await this.spaceShareService.getCollectingSnapshot(spaceId);
      if (!snapshot) {
        return;
      }
      await this.emitUpdated({
        ...snapshot,
        trigger,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      this.logger.warn(
        `수집 현황 이벤트 발행 실패: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async emitUpdated(payload: CollectingUpdatedPayload): Promise<void> {
    if (
      this.redisService.configured &&
      this.redisService.status === 'ready' &&
      this.subscriberReady
    ) {
      try {
        await this.redisService.publish(
          COLLECTING_REDIS_CHANNEL,
          JSON.stringify(payload),
        );
        return;
      } catch (error) {
        this.logger.warn(
          `Redis Pub/Sub 발행 실패(로컬 emit 폴백): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    this.emitLocal(payload);
  }

  private emitLocal(payload: CollectingUpdatedPayload): void {
    this.server
      ?.to(collectingRoomName(payload.spaceId))
      .emit(COLLECTING_SOCKET_EVENTS.UPDATED, payload);
  }
}
