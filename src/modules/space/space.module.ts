import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { SpaceController } from './space.controller.js';
import { SpaceRepository } from './space.repository.js';
import { SpaceService } from './space.service.js';

@Module({
  imports: [AuthModule],
  controllers: [SpaceController],
  providers: [SpaceRepository, SpaceService, RateLimitGuard],
})
export class SpaceModule {}
