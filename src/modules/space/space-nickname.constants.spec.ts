import { describe, expect, it } from 'vitest';
import { countGraphemes } from '../../common/validation/grapheme-length.js';
import { nicknameSchema } from './dto/space-validation.js';
import {
  generateRandomNickname,
  RANDOM_NICKNAME_ADJECTIVES,
  RANDOM_NICKNAME_NOUNS,
} from './space-nickname.constants.js';

describe('space-nickname.constants', () => {
  it('모든 형용사·명사 조합은 2~8자이며 nicknameSchema를 통과한다', () => {
    expect(RANDOM_NICKNAME_ADJECTIVES.length).toBeGreaterThanOrEqual(20);
    expect(RANDOM_NICKNAME_NOUNS.length).toBeGreaterThanOrEqual(20);

    const combinations = new Set<string>();
    for (const adj of RANDOM_NICKNAME_ADJECTIVES) {
      for (const noun of RANDOM_NICKNAME_NOUNS) {
        const candidate = `${adj}${noun}`;
        expect(candidate).toBe(candidate.trim());
        expect(candidate).not.toMatch(/\s/);
        expect(candidate.length).toBeGreaterThanOrEqual(2);
        expect(candidate.length).toBeLessThanOrEqual(8);
        expect(countGraphemes(candidate)).toBeGreaterThanOrEqual(2);
        expect(countGraphemes(candidate)).toBeLessThanOrEqual(8);
        expect(nicknameSchema.safeParse(candidate).success).toBe(true);
        combinations.add(candidate);
      }
    }

    expect(combinations.size).toBe(
      RANDOM_NICKNAME_ADJECTIVES.length * RANDOM_NICKNAME_NOUNS.length,
    );
  });

  it('이미 사용 중인 닉네임 목록을 제외하고 랜덤 닉네임을 생성한다', () => {
    const allCombos: string[] = [];
    for (const adj of RANDOM_NICKNAME_ADJECTIVES) {
      for (const noun of RANDOM_NICKNAME_NOUNS) {
        allCombos.push(`${adj}${noun}`);
      }
    }

    const onlyRemaining = allCombos[allCombos.length - 1];
    const excluded = allCombos.slice(0, -1);

    const picked = generateRandomNickname(excluded);
    expect(picked).toBe(onlyRemaining);
  });

  it('기본 조합이 모두 소진되어도 8자 이하의 중복 없는 닉네임을 생성한다', () => {
    const allCombos: string[] = [];
    for (const adj of RANDOM_NICKNAME_ADJECTIVES) {
      for (const noun of RANDOM_NICKNAME_NOUNS) {
        allCombos.push(`${adj}${noun}`);
      }
    }

    const picked = generateRandomNickname(allCombos);
    expect(allCombos).not.toContain(picked);
    expect(nicknameSchema.safeParse(picked).success).toBe(true);
    expect(picked.length).toBeLessThanOrEqual(8);
  });
});
