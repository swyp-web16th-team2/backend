import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { SpaceController } from './space.controller.js';
import { SpaceMyInputController } from './space-my-input.controller.js';
import { SpaceMyInputRepository } from './space-my-input.repository.js';
import { SpaceMyInputService } from './space-my-input.service.js';
import { SpaceRepository } from './space.repository.js';
import { SpaceService } from './space.service.js';

@Module({
  imports: [AuthModule],
  controllers: [SpaceController, SpaceMyInputController],
  providers: [
    SpaceRepository,
    SpaceService,
    SpaceMyInputRepository,
    SpaceMyInputService,
    RateLimitGuard,
  ],
})
export class SpaceModule {}
