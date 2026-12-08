import { randomInt } from 'node:crypto';

/**
 * 랜덤 닉네임 생성용 한국어 형용사 풀 (최대 4글자).
 * 명사 풀(최대 3글자)과 조합 시 항상 2~7글자로 생성되어 닉네임 길이 제한(2~8자)을 넘지 않는다.
 */
export const RANDOM_NICKNAME_ADJECTIVES = [
  '행복한',
  '신나는',
  '배고픈',
  '졸린',
  '용감한',
  '느긋한',
  '엉뚱한',
  '다정한',
  '활발한',
  '명랑한',
  '귀여운',
  '포근한',
  '산뜻한',
  '반짝이는',
  '씩씩한',
  '유쾌한',
  '든든한',
  '차분한',
  '깜찍한',
  '상큼한',
  '따뜻한',
  '수줍은',
  '재빠른',
  '부지런한',
] as const;

/** 랜덤 닉네임 생성용 한국어 명사 풀 (최대 3글자) */
export const RANDOM_NICKNAME_NOUNS = [
  '수달',
  '판다',
  '고래',
  '여우',
  '토끼',
  '호랑이',
  '고양이',
  '강아지',
  '펭귄',
  '다람쥐',
  '햄스터',
  '코알라',
  '부엉이',
  '병아리',
  '물개',
  '사자',
  '곰돌이',
  '치타',
  '미어캣',
  '쿼카',
] as const;

export function generateRandomNickname(
  excludeNicknames: readonly string[] = [],
): string {
  const excluded = new Set(excludeNicknames.map((n) => n.trim()));
  const available: string[] = [];

  for (const adj of RANDOM_NICKNAME_ADJECTIVES) {
    for (const noun of RANDOM_NICKNAME_NOUNS) {
      const candidate = `${adj}${noun}`;
      if (!excluded.has(candidate)) {
        available.push(candidate);
      }
    }
  }

  if (available.length > 0) {
    return available[randomInt(available.length)];
  }

  // 기본 조합이 모두 사용 중인 예외 상황(직접 DB 시드 등)에도 8자 이내 고유 닉네임을 만든다.
  for (let attempt = 0; attempt < 1_000; attempt++) {
    const adj =
      RANDOM_NICKNAME_ADJECTIVES[randomInt(RANDOM_NICKNAME_ADJECTIVES.length)];
    const noun = RANDOM_NICKNAME_NOUNS[randomInt(RANDOM_NICKNAME_NOUNS.length)];
    const suffix = String(randomInt(10, 100));
    const prefix = `${adj.slice(0, 3)}${noun.slice(0, 3)}`;
    const candidate = `${prefix.slice(0, 6)}${suffix}`;
    if (!excluded.has(candidate)) {
      return candidate;
    }
  }

  throw new Error('Failed to generate unique random nickname');
}
