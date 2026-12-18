import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DbModule } from './db/db.module.js';
import { HealthModule } from './health/health.module.js';
import { InternalMetricsModule } from './internal-metrics/internal-metrics.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BugReportModule } from './modules/bug-report/bug-report.module.js';
import { MapModule } from './modules/map/map.module.js';
import { PlaceModule } from './modules/place/place.module.js';
import { SpaceModule } from './modules/space/space.module.js';
import { UploadModule } from './modules/upload/upload.module.js';
import { WebhookModule } from './modules/webhook/webhook.module.js';
import { RedisModule } from './redis/redis.module.js';

@Module({
  imports: [
    DbModule,
    RedisModule,
    HealthModule,
    InternalMetricsModule,
    AuthModule,
    BugReportModule,
    MapModule,
    SpaceModule,
    PlaceModule,
    UploadModule,
    WebhookModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
