import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { AreaCongestionRepository } from './congestion/area-congestion.repository.js';
import { CitydataClient } from './congestion/citydata.client.js';
import { CongestionService } from './congestion/congestion.service.js';
import { MapController } from './map.controller.js';
import { MapRepository } from './map.repository.js';
import { MapService } from './map.service.js';
import { RoadIncidentCollectorService } from './road-incident/road-incident-collector.service.js';
import { RoadIncidentRepository } from './road-incident/road-incident.repository.js';
import { RoadIncidentSyncService } from './road-incident/road-incident-sync.service.js';
import { ItsEventClient } from './road-incident/its-event.client.js';
import { RoadLinkResolver } from './road-incident/road-link.resolver.js';
import { TopisAccInfoClient } from './road-incident/topis-acc-info.client.js';
import { TopisLinkInfoClient } from './road-incident/topis-link-info.client.js';

// 지도 탭(REQ-005). 도로통제는 주기 수집, 혼잡도는 조회 시 가져와 캐시하고 GET /map에서 합쳐 보여준다.
@Module({
  imports: [AuthModule],
  controllers: [MapController],
  providers: [
    MapRepository,
    MapService,
    RateLimitGuard,
    CitydataClient,
    AreaCongestionRepository,
    CongestionService,
    TopisAccInfoClient,
    RoadIncidentCollectorService,
    RoadIncidentRepository,
    RoadIncidentSyncService,
    TopisLinkInfoClient,
    RoadLinkResolver,
    ItsEventClient,
  ],
  exports: [RoadIncidentRepository, CongestionService],
})
export class MapModule {}
