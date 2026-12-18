import { Injectable, Logger } from '@nestjs/common';
import type { BugReportRecord } from './bug-report.entity.js';

const DISCORD_WEBHOOK_HOSTS = new Set([
  'discord.com',
  'discordapp.com',
  'ptb.discord.com',
  'canary.discord.com',
]);
const WEBHOOK_TIMEOUT_MS = 3_000;
const MAX_EMBED_DESCRIPTION_LENGTH = 4_000;
const MAX_FIELD_VALUE_LENGTH = 1_000;
const EMBED_COLOR_DANGER = 0xe23939;

export interface DiscordBugReportNotifyOptions {
  webhookUrl?: string;
  fetchFn?: typeof fetch;
}

function resolveWebhookUrl(rawValue: string | undefined): string | null {
  const trimmed = rawValue?.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== 'https:' ||
    !DISCORD_WEBHOOK_HOSTS.has(parsed.hostname.toLowerCase()) ||
    !parsed.pathname.startsWith('/api/webhooks/')
  ) {
    return null;
  }

  return parsed.toString();
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, maxLength - 1)}…`;
}

function buildDiscordPayload(report: BugReportRecord) {
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: '제보 ID', value: report.id, inline: true },
    {
      name: '프로필 ID',
      value: report.profileId ?? '비로그인',
      inline: true,
    },
    {
      name: '경로',
      value: truncateText(report.pagePath ?? '미제공', MAX_FIELD_VALUE_LENGTH),
      inline: false,
    },
  ];

  if (report.roomId) {
    fields.push({ name: '공간 ID', value: report.roomId, inline: true });
  }
  if (report.meetingId) {
    fields.push({ name: '모임 ID', value: report.meetingId, inline: true });
  }
  if (report.userAgent) {
    fields.push({
      name: 'User-Agent',
      value: truncateText(report.userAgent, MAX_FIELD_VALUE_LENGTH),
      inline: false,
    });
  }

  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: '🚨 새로운 오류 제보',
        description: truncateText(report.content, MAX_EMBED_DESCRIPTION_LENGTH),
        color: EMBED_COLOR_DANGER,
        fields,
        timestamp: report.createdAt.toISOString(),
      },
    ],
  };
}

@Injectable()
export class DiscordBugReportNotifier {
  private readonly logger = new Logger(DiscordBugReportNotifier.name);

  async notify(
    report: BugReportRecord,
    options?: DiscordBugReportNotifyOptions,
  ): Promise<void> {
    const rawUrl =
      options && 'webhookUrl' in options
        ? options.webhookUrl
        : process.env.DISCORD_BUG_REPORT_WEBHOOK_URL;
    const webhookUrl = resolveWebhookUrl(rawUrl);

    if (!webhookUrl) {
      if (rawUrl?.trim()) {
        this.logger.warn(
          'DISCORD_BUG_REPORT_WEBHOOK_URL 형식이 올바르지 않아 알림 전송을 건너뜁니다.',
        );
      }
      return;
    }

    const fetchFn = options?.fetchFn ?? globalThis.fetch;
    const started = performance.now();

    try {
      const response = await fetchFn(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(buildDiscordPayload(report)),
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });

      if (!response.ok) {
        this.logger.warn(
          `오류 제보 Discord 웹훅 전송 실패: HTTP ${response.status} (${Math.round(performance.now() - started)}ms)`,
        );
      }
    } catch (error) {
      const reason = error instanceof Error ? error.name : '알 수 없는 오류';
      this.logger.warn(
        `오류 제보 Discord 웹훅 전송 예외: ${reason} (${Math.round(performance.now() - started)}ms)`,
      );
    }
  }
}
