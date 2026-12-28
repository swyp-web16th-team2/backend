import { PlaceModule } from '../place/place.module.js';
import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { SpaceController } from './space.controller.js';
import { SpaceCollectingGateway } from './space-collecting.gateway.js';
import { SpaceHistoryController } from './space-history.controller.js';
import { SpaceHistoryRepository } from './space-history.repository.js';
import { SpaceHistoryService } from './space-history.service.js';
import { SpaceHomeController } from './space-home.controller.js';
import { SpaceHomeRepository } from './space-home.repository.js';
import { SpaceHomeService } from './space-home.service.js';
import { SpaceInputsController } from './space-inputs.controller.js';
import { SpaceInputsRepository } from './space-inputs.repository.js';
import { SpaceInputsService } from './space-inputs.service.js';
import { SpaceMeetingsController } from './space-meetings.controller.js';
import { SpaceMeetingsRepository } from './space-meetings.repository.js';
import { SpaceMeetingsService } from './space-meetings.service.js';
import { SpaceMyInputController } from './space-my-input.controller.js';
import { SpaceMyInputRepository } from './space-my-input.repository.js';
import { SpaceMyInputService } from './space-my-input.service.js';
import { SpaceNicknameController } from './space-nickname.controller.js';
import { SpaceNicknameService } from './space-nickname.service.js';
import { SpaceSettingsController } from './space-settings.controller.js';
import { SpaceSettingsRepository } from './space-settings.repository.js';
import { SpaceSettingsService } from './space-settings.service.js';
import { SpaceShareController } from './space-share.controller.js';
import { SpaceShareRepository } from './space-share.repository.js';
import { SpaceShareService } from './space-share.service.js';
import { SpacePresenceGateway } from './space-presence.gateway.js';
import { SpaceRepository } from './space.repository.js';
import { SpaceService } from './space.service.js';
import { SpaceVotingController } from './space-voting.controller.js';
import { SpaceVotingRepository } from './space-voting.repository.js';
import { SpaceVotingService } from './space-voting.service.js';

import { SpaceRecommendationService } from './space-recommendation.service.js';

@Module({
  imports: [AuthModule, PlaceModule],
  controllers: [
    SpaceController,
    SpaceNicknameController,
    SpaceMyInputController,
    SpaceVotingController,
    SpaceInputsController,
    SpaceMeetingsController,
    SpaceHistoryController,
    SpaceShareController,
    SpaceHomeController,
    SpaceSettingsController,
  ],
  providers: [
    SpaceRepository,
    SpaceService,
    SpaceNicknameService,
    SpaceMyInputRepository,
    SpaceMyInputService,
    SpaceVotingRepository,
    SpaceVotingService,
    SpaceRecommendationService,
    SpaceInputsRepository,
    SpaceInputsService,
    SpaceMeetingsRepository,
    SpaceMeetingsService,
    SpaceHistoryRepository,
    SpaceHistoryService,
    SpaceShareRepository,
    SpaceShareService,
    SpaceHomeRepository,
    SpaceHomeService,
    SpaceSettingsRepository,
    SpaceSettingsService,
    SpaceCollectingGateway,
    SpacePresenceGateway,
    RateLimitGuard,
  ],
  exports: [SpaceShareService],
})
export class SpaceModule {}
