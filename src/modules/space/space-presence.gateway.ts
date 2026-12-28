import {
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import cookieParser from 'cookie-parser';
import type { Request, Response } from 'express';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';
import { extractSessionToken } from '../auth/session-cookie.js';
import { SessionService } from '../auth/session.service.js';
import { roomIdParamSchema } from './dto/create-space.request.dto.js';
import {
  PRESENCE_SOCKET_EVENTS,
  PRESENCE_SOCKET_PATH,
  type PresenceUpdatedPayload,
  presenceRoomName,
  type SubscribePresenceAck,
} from './space-presence.entity.js';
import { SpaceShareService } from './space-share.service.js';

/** 새로고침·화면 이동으로 잠깐 끊긴 연결이 오프라인으로 깜빡이지 않게 기다리는 시간. */
const DISCONNECT_GRACE_MS = 3_000;
/** 연결된 채로 로그아웃·만료된 세션을 걸러내는 주기. */
const REVALIDATE_INTERVAL_MS = 60_000;

interface PresenceSocketData {
  spaceId?: string;
  /** 구독한 공간에 로그인한 프로필. 비로그인 구독자는 null이며 목록을 받기만 한다. */
  profileId?: string | null;
  /** 가장 최근 구독 요청. 늦게 끝난 이전 요청이 구독을 되돌리지 못하게 한다. */
  latestRequest?: symbol;
}

type PresenceSocket = Socket<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  PresenceSocketData
>;
type PresenceServer = Server<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  PresenceSocketData
>;

const parseCookies = cookieParser();

function sessionTokenOf(client: PresenceSocket): string {
  const request = client.request as Request;
  parseCookies(request, {} as Response, () => undefined);
  return extractSessionToken(request);
}

/**
 * 공간별 접속 중인 프로필 목록을 전달하는 게이트웨이.
 * ponytail: 이 프로세스에 붙은 소켓만 센다. backend 복제본을 늘리면 @socket.io/redis-adapter를 붙인다.
 */
@WebSocketGateway({
  path: PRESENCE_SOCKET_PATH,
  // 자동 복구는 세션 확인 없이 이전 프로필을 되살리므로 끈다. 재연결하면 다시 구독해야 한다.
  connectionStateRecovery: undefined,
})
export class SpacePresenceGateway
  implements OnModuleInit, OnModuleDestroy, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: PresenceServer;

  private readonly logger = new Logger(SpacePresenceGateway.name);
  private revalidateTimer?: NodeJS.Timeout;

  constructor(
    private readonly sessionService: SessionService,
    private readonly spaceShareService: SpaceShareService,
  ) {}

  onModuleInit(): void {
    this.revalidateTimer = setInterval(
      () => void this.revalidateSessions(),
      REVALIDATE_INTERVAL_MS,
    ).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.revalidateTimer);
  }

  @SubscribeMessage(PRESENCE_SOCKET_EVENTS.SUBSCRIBE)
  async handleSubscribe(
    @ConnectedSocket() client: PresenceSocket,
    @MessageBody() payload: unknown,
  ): Promise<SubscribePresenceAck> {
    const parsed = roomIdParamSchema.safeParse(payload);
    if (!parsed.success) {
      return { subscribed: false };
    }

    const spaceId = parsed.data;
    const request = Symbol(spaceId);
    client.data.latestRequest = request;
    if (!(await this.spaceShareService.hasSpace(spaceId))) {
      return { subscribed: false };
    }
    const profileId = await this.resolveProfileId(client, spaceId);
    if (!client.connected || client.data.latestRequest !== request) {
      return { subscribed: false };
    }

    const previousSpaceId = client.data.spaceId;
    client.data = { spaceId, profileId, latestRequest: request };
    // 메모리 어댑터의 leave·join은 동기로 끝난다. 사이에 await를 두면 다른 구독이 끼어들 수 있다.
    if (previousSpaceId && previousSpaceId !== spaceId) {
      void client.leave(presenceRoomName(previousSpaceId));
      this.broadcast(previousSpaceId);
    }
    void client.join(presenceRoomName(spaceId));
    this.broadcast(spaceId);
    return { subscribed: true, ...this.snapshot(spaceId) };
  }

  handleDisconnect(client: PresenceSocket): void {
    const { spaceId, profileId } = client.data;
    if (spaceId && profileId) {
      setTimeout(() => this.broadcast(spaceId), DISCONNECT_GRACE_MS).unref();
    }
  }

  async revalidateSessions(): Promise<void> {
    for (const client of this.server.sockets.sockets.values()) {
      const { data } = client;
      const { spaceId, profileId } = data;
      if (!spaceId || !profileId) {
        continue;
      }
      try {
        const current = await this.resolveProfileId(client, spaceId);
        // 조회하는 동안 다시 구독했으면 그 결과를 덮어쓰지 않는다.
        if (current !== profileId && client.data === data) {
          data.profileId = current;
          this.broadcast(spaceId);
        }
      } catch (error) {
        // DB 장애로 접속 표시를 끄지 않고 다음 주기에 다시 확인한다.
        this.logger.warn(
          `접속 세션 재확인 실패: ${error instanceof Error ? error.message : String(error)}`,
        );
        return;
      }
    }
  }

  private async resolveProfileId(
    client: PresenceSocket,
    spaceId: string,
  ): Promise<string | null> {
    const profile = await this.sessionService.resolveProfile(
      sessionTokenOf(client),
    );
    return profile?.spaceId === spaceId ? profile.id : null;
  }

  private snapshot(spaceId: string): PresenceUpdatedPayload {
    const { rooms } = this.server.sockets.adapter;
    const online = new Set<string>();
    for (const socketId of rooms.get(presenceRoomName(spaceId)) ?? []) {
      const profileId =
        this.server.sockets.sockets.get(socketId)?.data.profileId;
      if (profileId) {
        online.add(profileId);
      }
    }
    return { spaceId, onlineProfileIds: [...online] };
  }

  private broadcast(spaceId: string): void {
    this.server
      .to(presenceRoomName(spaceId))
      .emit(PRESENCE_SOCKET_EVENTS.UPDATED, this.snapshot(spaceId));
  }
}
