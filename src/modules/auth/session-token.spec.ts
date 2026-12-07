import { generateSessionToken, hashSessionToken } from './session-token.js';

describe('session-token', () => {
  it('256비트 이상의 base64url 랜덤 토큰과 SHA-256 hex 해시를 생성한다', () => {
    const first = generateSessionToken();
    const second = generateSessionToken();

    expect(first.rawToken).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(first.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first.rawToken).not.toBe(second.rawToken);
    expect(first.tokenHash).not.toBe(second.tokenHash);
    expect(hashSessionToken(first.rawToken)).toBe(first.tokenHash);
  });
});
