import {
  decodeNumericEntities,
  normalizeIncidentText,
  parseIncidentText,
} from './road-incident-text.js';

describe('decodeNumericEntities', () => {
  it('10진수·16진수 문자 참조를 실제 문자로 바꾼다', () => {
    expect(decodeNumericEntities('a&#13;b&#x0A;c&#x41;')).toBe('a\rb\ncA');
  });

  it('범위를 벗어난 값은 그대로 둔다', () => {
    expect(decodeNumericEntities('x&#99999999;y')).toBe('x&#99999999;y');
  });
});

describe('normalizeIncidentText', () => {
  it('줄마다 공백을 정리하고 빈 줄을 뺀 뒤 \\n으로 잇는다', () => {
    expect(
      normalizeIncidentText('  봉은교   공사 &#13;&#13;- 장소 :  봉은교  '),
    ).toBe('봉은교 공사\n- 장소 : 봉은교');
  });

  it('이미 정리된 문장은 그대로 둔다', () => {
    const text = '제목\n-장소 : 봉은교';
    expect(normalizeIncidentText(text)).toBe(text);
  });
});

describe('parseIncidentText', () => {
  it('안내문 형식에서 제목·장소·통제를 꺼낸다 (운영 실제 응답)', () => {
    expect(
      parseIncidentText(
        '탄천나들목 및 봉은교 구조개선공사\n-일시 : 26.4.7(화)10:00~27.2.28(일) 23:59\n-장소 : 봉은교\n-통제 : 양방향 전면통제',
      ),
    ).toEqual({
      title: '탄천나들목 및 봉은교 구조개선공사',
      place: '봉은교',
      control: '양방향 전면통제',
    });
  });

  it('기호 뒤 띄어쓰기가 달라도 읽는다', () => {
    expect(
      parseIncidentText(
        '탄천나들목 및 봉은교 구조개선공사\n- 장소 : 탄천나들목밑 탄천동로 본선\n- 통제 : 양방향 전면통제',
      ),
    ).toEqual({
      title: '탄천나들목 및 봉은교 구조개선공사',
      place: '탄천나들목밑 탄천동로 본선',
      control: '양방향 전면통제',
    });
  });

  it('한 줄짜리 사고 문장은 제목만 있고 장소·통제는 null', () => {
    expect(parseIncidentText('추돌사고')).toEqual({
      title: '추돌사고',
      place: null,
      control: null,
    });
  });

  it('&#13;가 남아 있는 예전 저장값도 읽는다', () => {
    expect(parseIncidentText('공사&#13;-장소 : 봉은교')).toEqual({
      title: '공사',
      place: '봉은교',
      control: null,
    });
  });

  it('빈 문장이면 모두 null', () => {
    expect(parseIncidentText('')).toEqual({
      title: null,
      place: null,
      control: null,
    });
  });
});
