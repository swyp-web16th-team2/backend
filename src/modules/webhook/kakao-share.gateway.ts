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
import { roomIdParamSchema } from '../space/dto/create-space.request.dto.js';
import { SpaceShareService } from '../space/space-share.service.js';
import {
  KAKAO_SHARE_REDIS_CHANNEL,
  KAKAO_SHARE_SOCKET_EVENTS,
  type KakaoShareSuccessEventPayload,
  shareRoomName,
} from './kakao-share-webhook.entity.js';

export interface SubscribeShareAck {
  subscribed: boolean;
  spaceId?: string;
}

@WebSocketGateway()
export class KakaoShareGateway implements OnModuleInit, OnModuleDestroy {
  @WebSocketServer()
  server?: Server;

  private readonly logger = new Logger(KakaoShareGateway.name);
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
      if (channel !== KAKAO_SHARE_REDIS_CHANNEL) {
        return;
      }
      try {
        const payload = JSON.parse(rawMessage) as KakaoShareSuccessEventPayload;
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
      await subscriber.subscribe(KAKAO_SHARE_REDIS_CHANNEL);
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

  @SubscribeMessage(KAKAO_SHARE_SOCKET_EVENTS.SUBSCRIBE)
  async handleSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<SubscribeShareAck> {
    const parsed = roomIdParamSchema.safeParse(payload);
    if (!parsed.success) {
      return { subscribed: false };
    }

    const spaceId = parsed.data;
    const exists = await this.spaceShareService.hasSpace(spaceId);
    if (!exists) {
      return { subscribed: false };
    }

    await client.join(shareRoomName(spaceId));
    return { subscribed: true, spaceId };
  }

  async emitShareSuccess(
    payload: KakaoShareSuccessEventPayload,
  ): Promise<void> {
    if (
      this.redisService.configured &&
      this.redisService.status === 'ready' &&
      this.subscriberReady
    ) {
      try {
        await this.redisService.publish(
          KAKAO_SHARE_REDIS_CHANNEL,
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

  private emitLocal(payload: KakaoShareSuccessEventPayload): void {
    this.server
      ?.to(shareRoomName(payload.spaceId))
      .emit(KAKAO_SHARE_SOCKET_EVENTS.SUCCESS, payload);
  }
}
