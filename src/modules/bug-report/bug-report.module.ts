import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { BugReportController } from './bug-report.controller.js';
import { BugReportRepository } from './bug-report.repository.js';
import { BugReportService } from './bug-report.service.js';
import { DiscordBugReportNotifier } from './discord-bug-report.notifier.js';

@Module({
  imports: [AuthModule],
  controllers: [BugReportController],
  providers: [
    BugReportRepository,
    BugReportService,
    DiscordBugReportNotifier,
    RateLimitGuard,
  ],
})
export class BugReportModule {}
