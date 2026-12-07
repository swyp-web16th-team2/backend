import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { KakaoLocalClient } from './kakao-local.client.js';
import { PlaceController } from './place.controller.js';
import { PlaceService } from './place.service.js';

@Module({
  imports: [AuthModule],
  controllers: [PlaceController],
  providers: [KakaoLocalClient, PlaceService, RateLimitGuard],
  exports: [KakaoLocalClient, PlaceService],
})
export class PlaceModule {}
