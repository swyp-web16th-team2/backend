import type { Request } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { BugReportController } from './bug-report.controller.js';
import type { BugReportService } from './bug-report.service.js';

const ROOM_ID = '550e8400-e29b-41d4-a716-446655440000';
const REPORT_ID = '880e8400-e29b-41d4-a716-446655440000';

describe('BugReportController', () => {
  it('POST /api/bug-reports는 쿠키와 User-Agent를 추출해 전달하고 id·createdAt만 반환한다', async () => {
    const create = vi.fn().mockResolvedValue({
      id: REPORT_ID,
      content: '오류 내용',
      pagePath: `/space/voting/${ROOM_ID}/wating`,
      roomId: ROOM_ID,
      meetingId: null,
      profileId: 'profile-1',
      userAgent: 'TestAgent/1.0',
      createdAt: new Date('2026-12-18T00:30:00.000Z'),
    });
    const controller = new BugReportController({
      create,
    } as unknown as BugReportService);

    const request = {
      cookies: { moit_session: 'raw-session-token' },
      headers: { 'user-agent': '  TestAgent/1.0  ' },
    } as unknown as Request;

    const response = await controller.create(request, {
      content: '오류 내용',
      pagePath: `/space/voting/${ROOM_ID}/wating`,
      roomId: ROOM_ID,
    });

    expect(create).toHaveBeenCalledWith({
      content: '오류 내용',
      pagePath: `/space/voting/${ROOM_ID}/wating`,
      roomId: ROOM_ID,
      meetingId: null,
      sessionToken: 'raw-session-token',
      userAgent: 'TestAgent/1.0',
    });
    expect(response).toEqual({
      id: REPORT_ID,
      createdAt: '2026-12-18T00:30:00.000Z',
    });
  });

  it('User-Agent가 500자를 넘으면 자르고, 쿠키가 없으면 null로 전달한다', async () => {
    const create = vi.fn().mockResolvedValue({
      id: REPORT_ID,
      content: '오류 내용',
      pagePath: null,
      roomId: null,
      meetingId: null,
      profileId: null,
      userAgent: 'a'.repeat(500),
      createdAt: new Date('2026-12-18T00:30:00.000Z'),
    });
    const controller = new BugReportController({
      create,
    } as unknown as BugReportService);

    const request = {
      cookies: {},
      headers: { 'user-agent': 'a'.repeat(600) },
    } as unknown as Request;

    await controller.create(request, {
      content: '오류 내용',
    });

    expect(create).toHaveBeenCalledWith({
      content: '오류 내용',
      pagePath: null,
      roomId: null,
      meetingId: null,
      sessionToken: null,
      userAgent: 'a'.repeat(500),
    });
  });
});
