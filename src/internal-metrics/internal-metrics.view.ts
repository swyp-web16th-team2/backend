import type {
  BugReportItem,
  MetricsCounts,
  MetricsReport,
} from './internal-metrics.repository.js';

const number = new Intl.NumberFormat('ko-KR');
const decimal = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('ko-KR', {
  style: 'percent',
  maximumFractionDigits: 1,
});
const dateTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  dateStyle: 'medium',
  timeStyle: 'short',
});

const styles = `
:root{color-scheme:light;font:16px/1.5 system-ui,sans-serif;color:#192738;background:#f5f7fa}
*{box-sizing:border-box}
body{margin:0}
main{max-width:1120px;margin:auto;padding:clamp(20px,5vw,60px) clamp(16px,4vw,44px)}
h1,h2,p{margin:0}
h1{font-size:clamp(28px,5vw,42px);letter-spacing:-.045em}
h2{font-size:19px}
.muted,small{color:#516276}
header p{margin-top:6px}
form{display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin:26px 0 14px}
label{display:grid;gap:5px;font-size:14px}
input,button{font:inherit;border:1px solid #9eacba;border-radius:7px;padding:8px 11px;min-height:44px}
input{background:#fff;color:inherit}
button{background:#075f56;color:#fff;border-color:#075f56;cursor:pointer}
:focus-visible{outline:3px solid #167d72;outline-offset:3px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:14px;margin:18px 0 24px}
article,.panel{border:1px solid #dbe3eb;background:#fff;border-radius:12px;padding:18px}
article strong{display:block;font-size:32px;font-variant-numeric:tabular-nums;margin:7px 0}
.panel>p{margin-top:5px}
.panel+.panel{margin-top:18px}
.scroll{overflow:auto;margin-top:12px}
table{width:100%;min-width:745px;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
caption{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
th,td{text-align:right;padding:10px 8px;border-bottom:1px solid #e6ecf1;white-space:nowrap}
th:first-child{text-align:left}
thead th{background:#eef3f6}
tbody tr:last-child>*{border:none}
.reports th,.reports td{text-align:left;vertical-align:top}
.wrap{white-space:pre-wrap;word-break:break-word;min-width:220px;max-width:440px}
.meta{white-space:normal;min-width:180px;max-width:280px;word-break:break-all;font-size:12px;color:#516276}
.action-link{display:inline-block;margin-left:8px;color:#075f56;font-weight:600;text-decoration:underline}
meter{width:65px;margin-right:8px;vertical-align:middle;accent-color:#08786a}
.error{color:#9e231d;margin-top:20px}
footer{font-size:14px;margin-top:18px;color:#516276}
`;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function rate(numerator: number, denominator: number): string {
  return denominator === 0 ? '—' : percent.format(numerator / denominator);
}

function dailyRate(numerator: number, denominator: number): string {
  if (denominator === 0) return '—';
  return `<meter min="0" max="1" value="${numerator / denominator}" aria-hidden="true"></meter>${rate(numerator, denominator)}`;
}

function duration(minutes: number | null): string {
  return minutes === null ? '—' : `${decimal.format(minutes)}분`;
}

function cards(total: MetricsCounts): string {
  return `<section class="cards" aria-label="기간 전체 지표">
    <article>
      <h2>장소 확정률</h2>
      <strong>${rate(total.confirmed, total.created)}</strong>
      <small>${number.format(total.created)}회 중 ${number.format(total.confirmed)}회 확정 · 진행 중 ${number.format(total.pending)}회</small>
    </article>
    <article>
      <h2>결정 소요 시간</h2>
      <strong>${duration(total.medianMinutes)}</strong>
      <small>모임 생성부터 장소 확정까지 걸린 시간의 중앙값</small>
    </article>
    <article>
      <h2>투표 완료율</h2>
      <strong>${rate(total.ballots, total.voters)}</strong>
      <small>대상 ${number.format(total.voters)}명 중 ${number.format(total.ballots)}명 제출 · 투표 중 ${number.format(total.votingInProgress)}회</small>
    </article>
    <article>
      <h2>오류 제보</h2>
      <strong>${number.format(total.bugReports)}건</strong>
      <small>선택한 기간 내 접수된 사용자 오류 제보</small>
    </article>
  </section>`;
}

function dayRows(days: MetricsReport['days']): string {
  return days
    .map(
      (day) => `<tr>
      <th scope="row">${day.date}</th>
      <td>${number.format(day.created)}</td>
      <td>${number.format(day.confirmed)}</td>
      <td>${dailyRate(day.confirmed, day.created)}</td>
      <td>${duration(day.medianMinutes)}</td>
      <td>${number.format(day.ballots)} / ${number.format(day.voters)}</td>
      <td>${dailyRate(day.ballots, day.voters)}</td>
      <td>${number.format(day.bugReports)}</td>
    </tr>`,
    )
    .join('');
}

function bugReportContext(item: BugReportItem): string {
  const parts: string[] = [];
  if (item.roomId) parts.push(`space: ${escapeHtml(item.roomId)}`);
  if (item.meetingId) parts.push(`meeting: ${escapeHtml(item.meetingId)}`);
  parts.push(
    item.profileId ? `member: ${escapeHtml(item.profileId)}` : '제보자: 익명',
  );
  parts.push(`id: ${escapeHtml(item.id)}`);
  if (item.userAgent) parts.push(`UA: ${escapeHtml(item.userAgent)}`);
  return parts.join('<br>');
}

function bugReportRows(bugReports: BugReportItem[]): string {
  return bugReports
    .map(
      (item) => `<tr>
      <td>${dateTime.format(item.createdAt)}</td>
      <td class="wrap">${escapeHtml(item.content)}</td>
      <td class="meta">${item.pagePath ? escapeHtml(item.pagePath) : '—'}</td>
      <td class="meta">${bugReportContext(item)}</td>
    </tr>`,
    )
    .join('');
}

function bugReportPanel(
  totalCount: number,
  bugReports: BugReportItem[],
  start: string,
  end: string,
  showAllReports: boolean,
): string {
  if (totalCount === 0 || bugReports.length === 0) {
    return `<section class="panel">
      <h2>오류 제보 내역</h2>
      <p class="muted">선택한 기간에 접수된 오류 제보가 없습니다.</p>
    </section>`;
  }

  let description: string;
  if (totalCount > bugReports.length) {
    description = `최신순 ${number.format(bugReports.length)}건만 표시 중입니다 (전체 ${number.format(totalCount)}건). <a class="action-link" href="?start=${start}&amp;end=${end}&amp;allReports=1">전체 ${number.format(totalCount)}건 보기</a>`;
  } else if (showAllReports && totalCount > 100) {
    description = `전체 ${number.format(totalCount)}건을 최신순으로 표시 중입니다. <a class="action-link" href="?start=${start}&amp;end=${end}">최신 100건만 보기</a>`;
  } else {
    description = `총 ${number.format(totalCount)}건이 최신순으로 표시됩니다.`;
  }

  return `<section class="panel">
    <h2>오류 제보 내역</h2>
    <p class="muted">${description}</p>
    <div class="scroll" role="region" aria-label="오류 제보 내역 표" tabindex="0">
      <table class="reports">
        <caption>접수된 사용자 오류 제보 상세 목록</caption>
        <thead><tr>
          <th scope="col">접수 시각 (KST)</th>
          <th scope="col">내용</th>
          <th scope="col">페이지 경로</th>
          <th scope="col">컨텍스트</th>
        </tr></thead>
        <tbody>${bugReportRows(bugReports)}</tbody>
      </table>
    </div>
  </section>`;
}

function results(
  report: MetricsReport,
  start: string,
  end: string,
  showAllReports: boolean,
): string {
  return `<p class="muted">집계 시각 ${dateTime.format(report.refreshedAt)} KST</p>
  ${cards(report.total)}
  <section class="panel">
    <h2>모임 생성일별 지표</h2>
    <p class="muted">각 날짜에 생성된 모임과 접수된 오류 제보의 현재 결과입니다.</p>
    <div class="scroll" role="region" aria-label="모임 생성일별 집계 표" tabindex="0">
      <table>
        <caption>모임 생성일별 장소 확정, 투표, 오류 제보 지표</caption>
        <thead><tr>
          <th scope="col">생성일 (KST)</th>
          <th scope="col">생성</th>
          <th scope="col">확정</th>
          <th scope="col">장소 확정률</th>
          <th scope="col">결정 시간</th>
          <th scope="col">투표 제출 / 대상</th>
          <th scope="col">투표 완료율</th>
          <th scope="col">오류 제보</th>
        </tr></thead>
        <tbody>${dayRows(report.days)}</tbody>
      </table>
    </div>
  </section>
  ${bugReportPanel(report.total.bugReports, report.bugReports, start, end, showAllReports)}
  <footer>투표 완료율은 투표가 종료된 회차의 시작 시점 대상자만 집계합니다. 대상자가 없거나 확정 기록이 없는 지표는 ‘—’로 표시합니다.</footer>`;
}

interface DashboardView {
  start: string;
  end: string;
  today: string;
  showAllReports?: boolean;
  report?: MetricsReport;
  error?: string;
}

export function renderDashboard({
  start,
  end,
  today,
  showAllReports = false,
  report,
  error,
}: DashboardView): string {
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>SWYP 실사용 지표</title>
  <style>${styles}</style>
</head>
<body><main>
  <header>
    <h1>SWYP 실사용 지표</h1>
    <p class="muted">선택한 기간에 생성된 모임의 장소 확정, 투표, 오류 제보 현황을 집계합니다.</p>
  </header>
  <form method="get">
    <label>시작일 (KST)<input type="date" name="start" value="${start}" max="${today}" required></label>
    <label>종료일 (KST)<input type="date" name="end" value="${end}" max="${today}" required></label>
    ${showAllReports ? '<input type="hidden" name="allReports" value="1">' : ''}
    <button type="submit">조회</button>
  </form>
  ${error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : ''}
  ${report ? results(report, start, end, showAllReports) : ''}
</main></body>
</html>`;
}
