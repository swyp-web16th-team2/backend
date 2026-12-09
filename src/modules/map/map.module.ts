import { Module } from '@nestjs/common';
import { AreaCongestionRepository } from './congestion/area-congestion.repository.js';
import { CitydataClient } from './congestion/citydata.client.js';
import { CongestionService } from './congestion/congestion.service.js';
import { RoadIncidentCollectorService } from './road-incident/road-incident-collector.service.js';
import { RoadIncidentRepository } from './road-incident/road-incident.repository.js';
import { RoadIncidentSyncService } from './road-incident/road-incident-sync.service.js';
import { TopisAccInfoClient } from './road-incident/topis-acc-info.client.js';

// 지도 탭(REQ-005). 도로통제는 주기 수집, 혼잡도는 조회 시 가져와 캐시한다. GET /map은 다음 브랜치에서 추가한다.
@Module({
  providers: [
    CitydataClient,
    AreaCongestionRepository,
    CongestionService,
    TopisAccInfoClient,
    RoadIncidentCollectorService,
    RoadIncidentRepository,
    RoadIncidentSyncService,
  ],
  exports: [RoadIncidentRepository, CongestionService],
})
export class MapModule {}
