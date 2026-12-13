import { Module } from '@nestjs/common';
import { InternalMetricsController } from './internal-metrics.controller.js';
import { InternalMetricsRepository } from './internal-metrics.repository.js';

@Module({
  controllers: [InternalMetricsController],
  providers: [InternalMetricsRepository],
})
export class InternalMetricsModule {}
