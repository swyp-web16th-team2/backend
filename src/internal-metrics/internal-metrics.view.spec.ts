import { describe, expect, it } from 'vitest';
import type { MetricsReport } from './internal-metrics.repository.js';
import { renderDashboard } from './internal-metrics.view.js';

function createReport(overrides: Partial<MetricsReport> = {}): MetricsReport {
  return {
    refreshedAt: new Date('2026-12-18T02:00:00Z'),
    total: {
      created: 2,
      confirmed: 1,
      pending: 1,
      medianMinutes: 15,
      votingInProgress: 0,
      voters: 3,
      ballots: 3,
      bugReports: 0,
    },
    days: [
      {
        date: '2026-12-18',
        created: 2,
        confirmed: 1,
        pending: 1,
        medianMinutes: 15,
        votingInProgress: 0,
        voters: 3,
        ballots: 3,
        bugReports: 0,
      },
    ],
    bugReports: [],
    ...overrides,
  };
}

describe('renderDashboard', () => {
  it('오류 제보가 없으면 빈 상태 안내를 렌더링한다', () => {
    const html = renderDashboard({
      start: '2026-12-05',
      end: '2026-12-18',
      today: '2026-12-18',
      report: createReport(),
    });

    expect(html).toContain('<h2>오류 제보</h2>');
    expect(html).toContain('<strong>0건</strong>');
    expect(html).toContain('선택한 기간에 접수된 오류 제보가 없습니다.');
  });

  it('오류 제보 내역의 사용자 입력 필드를 모두 HTML 이스케이프한다', () => {
    const html = renderDashboard({
      start: '2026-12-05',
      end: '2026-12-18',
      today: '2026-12-18',
      report: createReport({
        total: {
          ...createReport().total,
          bugReports: 150,
        },
        bugReports: [
          {
            id: '00000000-0000-4000-8000-000000000001',
            content: '<img src=x onerror="alert(1)"> & 확인',
            pagePath: '/space/"test"?a=1&b=2',
            roomId: '00000000-0000-4000-8000-000000000011',
            meetingId: '00000000-0000-4000-8000-000000000022',
            profileId: null,
            userAgent: 'UA <script>bad()</script>',
            createdAt: new Date('2026-12-18T01:30:00Z'),
          },
        ],
      }),
    });

    expect(html).toContain('<strong>150건</strong>');
    expect(html).toContain('최신순 1건만 표시합니다 (전체 150건).');
    expect(html).toContain(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; 확인',
    );
    expect(html).toContain('/space/&quot;test&quot;?a=1&amp;b=2');
    expect(html).toContain('UA &lt;script&gt;bad()&lt;/script&gt;');
    expect(html).toContain('제보자: 익명');
    expect(html).toContain('space: 00000000-0000-4000-8000-000000000011');
    expect(html).toContain('meeting: 00000000-0000-4000-8000-000000000022');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>bad()');
  });
});
