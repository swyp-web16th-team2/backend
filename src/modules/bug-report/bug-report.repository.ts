import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaService } from '../../db/prisma.service.js';
import type {
  BugReportRecord,
  PersistBugReportInput,
} from './bug-report.entity.js';

@Injectable()
export class BugReportRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  async create(input: PersistBugReportInput): Promise<BugReportRecord> {
    const created = await this.txHost.tx.bugReport.create({
      data: {
        content: input.content,
        pagePath: input.pagePath,
        roomId: input.roomId,
        meetingId: input.meetingId,
        profileId: input.profileId,
        userAgent: input.userAgent,
      },
      select: {
        id: true,
        content: true,
        pagePath: true,
        roomId: true,
        meetingId: true,
        profileId: true,
        userAgent: true,
        createdAt: true,
      },
    });

    return {
      id: created.id,
      content: created.content,
      pagePath: created.pagePath,
      roomId: created.roomId,
      meetingId: created.meetingId,
      profileId: created.profileId,
      userAgent: created.userAgent,
      createdAt: created.createdAt,
    };
  }
}
