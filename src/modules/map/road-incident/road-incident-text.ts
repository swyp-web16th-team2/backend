// TOPIS 돌발 정보 문장(acc_info)을 다루는 순수 함수 모음.
//
// 공사·행사 같은 장기 통제는 아래처럼 줄바꿈(&#13;)으로 나뉜 안내문 형식으로 온다.
//   탄천나들목 및 봉은교 구조개선공사
//   -일시 : 26.4.7(화)10:00~27.2.28(일) 23:59
//   -장소 : 봉은교
//   -통제 : 양방향 전면통제
// 사고·고장은 "추돌사고"처럼 한 줄만 오는 경우가 많다.

/** &#13; / &#x0D; 같은 숫자 문자 참조를 실제 문자로 바꾼다. */
export function decodeNumericEntities(value: string): string {
  return value.replace(/&#(x[0-9a-f]+|\d+);/gi, (match, code: string) => {
    const point =
      code[0] === 'x' || code[0] === 'X'
        ? Number.parseInt(code.slice(1), 16)
        : Number.parseInt(code, 10);
    if (!Number.isFinite(point) || point < 0 || point > 0x10ffff) {
      return match;
    }
    return String.fromCodePoint(point);
  });
}

/**
 * acc_info 원문을 저장용 문장으로 정리한다.
 * 문자 참조를 풀고, 줄마다 공백을 정리한 뒤 빈 줄을 빼고 \n으로 잇는다.
 */
export function normalizeIncidentText(accInfo: string): string {
  return decodeNumericEntities(accInfo)
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

export interface IncidentTextParts {
  /** 첫 번째 안내 줄. 문장이 비어 있으면 null. */
  title: string | null;
  /** "장소 :" 줄의 값. 없으면 null. */
  place: string | null;
  /** "통제 :" 줄의 값. 없으면 null. */
  control: string | null;
}

// "-장소 : 봉은교", "- 장소: 봉은교", "○ 장소 : 봉은교"처럼 앞 기호와 띄어쓰기가 조금씩 다르다.
const LABEL_LINE = /^[\s\-–·•○●▶*]*([가-힣]{2,4})\s*[:：]\s*(.*)$/;

const PLACE_LABELS = new Set(['장소', '위치', '구간']);
const CONTROL_LABELS = new Set(['통제', '통제내용', '통제사항']);

function parseLabelLine(line: string): { label: string; value: string } | null {
  const match = LABEL_LINE.exec(line);
  if (!match) return null;
  return { label: match[1], value: match[2].trim() };
}

/** 정리된 문장(normalizeIncidentText 결과)에서 제목·장소·통제 내용을 꺼낸다. */
export function parseIncidentText(description: string): IncidentTextParts {
  const lines = normalizeIncidentText(description).split('\n');

  let title: string | null = null;
  let place: string | null = null;
  let control: string | null = null;

  for (const line of lines) {
    if (!line) continue;
    const labeled = parseLabelLine(line);

    if (labeled) {
      if (!place && PLACE_LABELS.has(labeled.label) && labeled.value) {
        place = labeled.value;
        continue;
      }
      if (!control && CONTROL_LABELS.has(labeled.label) && labeled.value) {
        control = labeled.value;
        continue;
      }
      // "-일시 : ..." 같은 다른 항목은 제목으로 쓰지 않는다.
      continue;
    }

    if (!title) title = line;
  }

  return { title, place, control };
}
