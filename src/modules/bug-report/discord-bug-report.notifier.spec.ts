import { describe, expect, it, vi } from 'vitest';
import type { BugReportRecord } from './bug-report.entity.js';
import { DiscordBugReportNotifier } from './discord-bug-report.notifier.js';

const REPORT: BugReportRecord = {
  id: '880e8400-e29b-41d4-a716-446655440000',
  content: '공유 버튼이 동작하지 않아요 @everyone',
  pagePath: '/space/voting/550e8400-e29b-41d4-a716-446655440000/wating',
  roomId: '550e8400-e29b-41d4-a716-446655440000',
  meetingId: '660e8400-e29b-41d4-a716-446655440000',
  profileId: '770e8400-e29b-41d4-a716-446655440000',
  userAgent: 'Mozilla/5.0 (iPhone)',
  createdAt: new Date('2026-12-18T00:30:00.000Z'),
};

describe('DiscordBugReportNotifier', () => {
  it('웹훅 URL이 비어있거나 Discord 웹훅 형식이 아니면 요청을 보내지 않고 정상 종료한다', async () => {
    const notifier = new DiscordBugReportNotifier();
    const fetchFn = vi.fn<typeof fetch>();

    await notifier.notify(REPORT, { webhookUrl: '', fetchFn });
    await notifier.notify(REPORT, {
      webhookUrl: 'https://example.com/api/webhooks/1/secret',
      fetchFn,
    });
    await notifier.notify(REPORT, {
      webhookUrl: 'http://discord.com/api/webhooks/1/secret',
      fetchFn,
    });
    await notifier.notify(REPORT, {
      webhookUrl: 'https://discord.com/channels/1/2',
      fetchFn,
    });

    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('유효한 Discord 웹훅 URL이면 멘션을 비활성화한 embed JSON을 POST한다', async () => {
    const notifier = new DiscordBugReportNotifier();
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 204 }));
    const webhookUrl = 'https://discord.com/api/webhooks/123456/secret-token';

    await notifier.notify(REPORT, { webhookUrl, fetchFn });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchFn.mock.calls[0];
    expect(calledUrl).toBe(webhookUrl);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });

    const payload = JSON.parse(init?.body as string) as {
      allowed_mentions: { parse: string[] };
      embeds: Array<{
        title: string;
        description: string;
        fields: Array<{ name: string; value: string }>;
        timestamp: string;
      }>;
    };
    expect(payload.allowed_mentions).toEqual({ parse: [] });
    expect(payload.embeds[0]?.title).toBe('🚨 새로운 오류 제보');
    expect(payload.embeds[0]?.description).toBe(REPORT.content);
    expect(payload.embeds[0]?.timestamp).toBe('2026-12-18T00:30:00.000Z');
    expect(payload.embeds[0]?.fields).toEqual([
      { name: '제보 ID', value: REPORT.id, inline: true },
      { name: '프로필 ID', value: REPORT.profileId, inline: true },
      { name: '경로', value: REPORT.pagePath, inline: false },
      { name: '공간 ID', value: REPORT.roomId, inline: true },
      { name: '모임 ID', value: REPORT.meetingId, inline: true },
      { name: 'User-Agent', value: REPORT.userAgent, inline: false },
    ]);
  });

  it('HTTP 오류 응답이나 네트워크 예외가 발생해도 예외를 던지지 않고 웹훅 URL을 로그에 남기지 않는다', async () => {
    const notifier = new DiscordBugReportNotifier();
    const loggerWarn = vi
      .spyOn(notifier['logger'], 'warn')
      .mockImplementation(() => {});
    const secretWebhookUrl =
      'https://discord.com/api/webhooks/123456/very-secret-token';

    const failingStatusFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('bad', { status: 500 }));
    await expect(
      notifier.notify(REPORT, {
        webhookUrl: secretWebhookUrl,
        fetchFn: failingStatusFetch,
      }),
    ).resolves.toBeUndefined();

    const networkErrorFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError(`fetch failed ${secretWebhookUrl}`));
    await expect(
      notifier.notify(REPORT, {
        webhookUrl: secretWebhookUrl,
        fetchFn: networkErrorFetch,
      }),
    ).resolves.toBeUndefined();

    expect(loggerWarn).toHaveBeenCalledTimes(2);
    for (const [message] of loggerWarn.mock.calls) {
      expect(String(message)).not.toContain('very-secret-token');
      expect(String(message)).not.toContain('discord.com/api/webhooks');
    }
  });
});
