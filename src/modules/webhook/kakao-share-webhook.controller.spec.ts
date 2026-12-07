import 'reflect-metadata';
import { HttpStatus } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it, vi } from 'vitest';
import { KakaoShareWebhookController } from './kakao-share-webhook.controller.js';
import type { KakaoShareWebhookService } from './kakao-share-webhook.service.js';

const ROOM_ID = '550e8400-e29b-41d4-a716-446655440000';
const MEETING_ID = '660e8400-e29b-41d4-a716-446655440000';

describe('KakaoShareWebhookController', () => {
  it('POST /api/webhooks/kakao-share가 HttpStatus.OK(200)과 DTO를 반환한다', async () => {
    const sharedAt = new Date('2026-12-07T06:00:00.000Z');
    const votingAutoStartAt = new Date('2026-12-09T06:00:00.000Z');
    const handleShareWebhook = vi.fn(async () => ({
      duplicate: false,
      spaceId: ROOM_ID,
      meetingId: MEETING_ID,
      sharedAt,
      votingAutoStartAt,
      chatType: 'DirectChat',
    }));

    const controller = new KakaoShareWebhookController({
      handleShareWebhook,
    } as unknown as KakaoShareWebhookService);

    const handlerDescriptor = Object.getOwnPropertyDescriptor(
      KakaoShareWebhookController.prototype,
      'handleKakaoShareWebhook',
    );
    const httpCode = Reflect.getMetadata(
      HTTP_CODE_METADATA,
      handlerDescriptor?.value as object,
    ) as number | undefined;
    expect(httpCode).toBe(HttpStatus.OK);

    const response = await controller.handleKakaoShareWebhook(
      {
        shareRequestId: ROOM_ID,
        CHAT_TYPE: 'DirectChat',
        HASH_CHAT_ID: 'hash-1',
      },
      'resource-123',
    );

    expect(handleShareWebhook).toHaveBeenCalledWith({
      spaceId: ROOM_ID,
      chatType: 'DirectChat',
      hashChatId: 'hash-1',
      resourceId: 'resource-123',
    });
    expect(response).toEqual({
      duplicate: false,
      spaceId: ROOM_ID,
      meetingId: MEETING_ID,
      sharedAt: '2026-12-07T06:00:00.000Z',
      votingAutoStartAt: '2026-12-09T06:00:00.000Z',
      chatType: 'DirectChat',
    });
  });
});
