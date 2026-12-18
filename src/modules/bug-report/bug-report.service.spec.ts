import { describe, expect, it, vi } from 'vitest';
import type { SessionService } from '../auth/session.service.js';
import type { BugReportRepository } from './bug-report.repository.js';
import { BugReportService } from './bug-report.service.js';
import type { DiscordBugReportNotifier } from './discord-bug-report.notifier.js';

const ROOM_ID = '550e8400-e29b-41d4-a716-446655440000';
const MEETING_ID = '660e8400-e29b-41d4-a716-446655440000';
const PROFILE_ID = '770e8400-e29b-41d4-a716-446655440000';
const REPORT_ID = '880e8400-e29b-41d4-a716-446655440000';

describe('BugReportService', () => {
  it('세션 토큰이 없으면 SessionService를 호출하지 않고 profileId: null로 저장 후 Discord 알림을 보낸다', async () => {
    const saved = {
      id: REPORT_ID,
      content: '공유 버튼이 안 눌려요',
      pagePath: '/space/invitation/test/form/profile',
      roomId: ROOM_ID,
      meetingId: null,
      profileId: null,
      userAgent: 'Mozilla/5.0',
      createdAt: new Date('2026-12-18T00:30:00.000Z'),
    };
    const create = vi.fn().mockResolvedValue(saved);
    const resolveProfileId = vi.fn();
    const notify = vi.fn().mockResolvedValue(undefined);
    const service = new BugReportService(
      { create } as unknown as BugReportRepository,
      { resolveProfileId } as unknown as SessionService,
      { notify } as unknown as DiscordBugReportNotifier,
    );

    const result = await service.create({
      content: '공유 버튼이 안 눌려요',
      pagePath: '/space/invitation/test/form/profile',
      roomId: ROOM_ID,
      meetingId: null,
      sessionToken: null,
      userAgent: 'Mozilla/5.0',
    });

    expect(resolveProfileId).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith({
      content: '공유 버튼이 안 눌려요',
      pagePath: '/space/invitation/test/form/profile',
      roomId: ROOM_ID,
      meetingId: null,
      profileId: null,
      userAgent: 'Mozilla/5.0',
    });
    expect(notify).toHaveBeenCalledWith(saved);
    expect(result.id).toBe(REPORT_ID);
  });

  it('세션 토큰이 유효하면 profileId를 함께 저장하고 Discord 알림을 보낸다', async () => {
    const saved = {
      id: REPORT_ID,
      content: '투표 제출이 안 됩니다',
      pagePath: `/space/voting/${ROOM_ID}/progress/${MEETING_ID}`,
      roomId: ROOM_ID,
      meetingId: MEETING_ID,
      profileId: PROFILE_ID,
      userAgent: 'Mozilla/5.0',
      createdAt: new Date('2026-12-18T00:30:00.000Z'),
    };
    const create = vi.fn().mockResolvedValue(saved);
    const resolveProfileId = vi.fn().mockResolvedValue(PROFILE_ID);
    const notify = vi.fn().mockResolvedValue(undefined);
    const service = new BugReportService(
      { create } as unknown as BugReportRepository,
      { resolveProfileId } as unknown as SessionService,
      { notify } as unknown as DiscordBugReportNotifier,
    );

    const result = await service.create({
      content: '투표 제출이 안 됩니다',
      pagePath: `/space/voting/${ROOM_ID}/progress/${MEETING_ID}`,
      roomId: ROOM_ID,
      meetingId: MEETING_ID,
      sessionToken: 'valid-session-token',
      userAgent: 'Mozilla/5.0',
    });

    expect(resolveProfileId).toHaveBeenCalledWith('valid-session-token');
    expect(create).toHaveBeenCalledWith({
      content: '투표 제출이 안 됩니다',
      pagePath: `/space/voting/${ROOM_ID}/progress/${MEETING_ID}`,
      roomId: ROOM_ID,
      meetingId: MEETING_ID,
      profileId: PROFILE_ID,
      userAgent: 'Mozilla/5.0',
    });
    expect(notify).toHaveBeenCalledWith(saved);
    expect(result.profileId).toBe(PROFILE_ID);
  });

  it('세션 토큰이 만료되었거나 무효해도(null 반환) 익명으로 정상 저장한다', async () => {
    const saved = {
      id: REPORT_ID,
      content: '세션이 자꾸 풀려요',
      pagePath: null,
      roomId: null,
      meetingId: null,
      profileId: null,
      userAgent: null,
      createdAt: new Date('2026-12-18T00:30:00.000Z'),
    };
    const create = vi.fn().mockResolvedValue(saved);
    const resolveProfileId = vi.fn().mockResolvedValue(null);
    const notify = vi.fn().mockResolvedValue(undefined);
    const service = new BugReportService(
      { create } as unknown as BugReportRepository,
      { resolveProfileId } as unknown as SessionService,
      { notify } as unknown as DiscordBugReportNotifier,
    );

    await service.create({
      content: '세션이 자꾸 풀려요',
      pagePath: null,
      roomId: null,
      meetingId: null,
      sessionToken: 'expired-token',
      userAgent: null,
    });

    expect(resolveProfileId).toHaveBeenCalledWith('expired-token');
    expect(create).toHaveBeenCalledWith({
      content: '세션이 자꾸 풀려요',
      pagePath: null,
      roomId: null,
      meetingId: null,
      profileId: null,
      userAgent: null,
    });
    expect(notify).toHaveBeenCalledWith(saved);
  });
});
