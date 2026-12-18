import { Injectable } from '@nestjs/common';
import { SessionService } from '../auth/session.service.js';
import type {
  BugReportRecord,
  CreateBugReportCommand,
} from './bug-report.entity.js';
import { BugReportRepository } from './bug-report.repository.js';
import { DiscordBugReportNotifier } from './discord-bug-report.notifier.js';

@Injectable()
export class BugReportService {
  constructor(
    private readonly bugReportRepository: BugReportRepository,
    private readonly sessionService: SessionService,
    private readonly discordNotifier: DiscordBugReportNotifier,
  ) {}

  async create(command: CreateBugReportCommand): Promise<BugReportRecord> {
    const profileId = command.sessionToken
      ? await this.sessionService.resolveProfileId(command.sessionToken)
      : null;

    const created = await this.bugReportRepository.create({
      content: command.content,
      pagePath: command.pagePath,
      roomId: command.roomId,
      meetingId: command.meetingId,
      profileId,
      userAgent: command.userAgent,
    });

    await this.discordNotifier.notify(created);

    return created;
  }
}
