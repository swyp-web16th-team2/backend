import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { MeProfileRepository } from './me-profile.repository.js';
import { MeProfileService } from './me-profile.service.js';
import { MeController } from './me.controller.js';
import { PinAttemptLimiter } from './pin-attempt.limiter.js';
import { SessionAuthGuard } from './session-auth.guard.js';
import { SessionController } from './session.controller.js';
import { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';

@Module({
  controllers: [MeController, SessionController],
  providers: [
    SessionRepository,
    SessionService,
    SessionAuthGuard,
    PinAttemptLimiter,
    MeProfileRepository,
    MeProfileService,
    RateLimitGuard,
  ],
  exports: [SessionService, SessionAuthGuard, PinAttemptLimiter],
})
export class AuthModule {}
