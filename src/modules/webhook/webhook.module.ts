import { Module } from '@nestjs/common';
import { SpaceModule } from '../space/space.module.js';
import { KakaoShareGateway } from './kakao-share.gateway.js';
import { KakaoShareWebhookController } from './kakao-share-webhook.controller.js';
import { KakaoShareWebhookService } from './kakao-share-webhook.service.js';
import { KakaoWebhookAuthGuard } from './kakao-webhook-auth.guard.js';

@Module({
  imports: [SpaceModule],
  controllers: [KakaoShareWebhookController],
  providers: [
    KakaoWebhookAuthGuard,
    KakaoShareGateway,
    KakaoShareWebhookService,
  ],
})
export class WebhookModule {}
