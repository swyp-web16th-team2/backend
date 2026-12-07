import { Module } from '@nestjs/common';
import { RoadIncidentCollectorService } from './road-incident/road-incident-collector.service.js';
import { TopisAccInfoClient } from './road-incident/topis-acc-info.client.js';

// 지도 탭(REQ-005). 지금은 도로통제 수집기만 있고, 혼잡도 수집과 GET /map은 다음 브랜치에서 추가한다.
@Module({
  providers: [TopisAccInfoClient, RoadIncidentCollectorService],
  exports: [RoadIncidentCollectorService],
})
export class MapModule {}
