import { isValidBasicAuth, resolveSwaggerAuthMode } from './swagger.js';

function basicHeader(user: string, password: string): string {
  const token = Buffer.from(`${user}:${password}`, 'utf8').toString('base64');
  return `Basic ${token}`;
}

describe('Swagger Basic Auth 유틸', () => {
  describe('isValidBasicAuth', () => {
    it('유효한 Basic 인증 헤더를 통과시킨다', () => {
      expect(
        isValidBasicAuth(basicHeader('swyp', 'secret'), 'swyp', 'secret'),
      ).toBe(true);
    });

    it('비밀번호에 콜론(:)이 포함돼도 정확히 검증한다', () => {
      expect(
        isValidBasicAuth(basicHeader('swyp', 'ab:cd:ef'), 'swyp', 'ab:cd:ef'),
      ).toBe(true);
    });

    it('스킴 대소문자를 구분하지 않는다', () => {
      const token = Buffer.from('swyp:secret', 'utf8').toString('base64');
      expect(isValidBasicAuth(`basic ${token}`, 'swyp', 'secret')).toBe(true);
    });

    it('아이디·비밀번호가 다르거나 형식이 잘못되면 false를 반환한다', () => {
      expect(isValidBasicAuth(undefined, 'swyp', 'secret')).toBe(false);
      expect(isValidBasicAuth('Bearer token', 'swyp', 'secret')).toBe(false);
      expect(isValidBasicAuth('Basic invalid', 'swyp', 'secret')).toBe(false);
      expect(
        isValidBasicAuth(basicHeader('wrong', 'secret'), 'swyp', 'secret'),
      ).toBe(false);
      expect(
        isValidBasicAuth(basicHeader('swyp', 'wrong'), 'swyp', 'secret'),
      ).toBe(false);
    });
  });

  describe('resolveSwaggerAuthMode', () => {
    it('아이디와 비밀번호가 모두 있으면 basic 모드를 반환한다', () => {
      expect(
        resolveSwaggerAuthMode({
          user: 'swyp',
          password: 'secret',
          nodeEnv: 'production',
        }),
      ).toEqual({ kind: 'basic', user: 'swyp', password: 'secret' });
    });

    it('비운영 환경에서 계정이 없으면 open 모드를 반환한다', () => {
      expect(
        resolveSwaggerAuthMode({
          user: '',
          password: '',
          nodeEnv: 'development',
        }),
      ).toEqual({ kind: 'open' });
    });

    it('운영 환경에서 계정이 없으면 misconfigured(차단) 모드를 반환한다', () => {
      expect(
        resolveSwaggerAuthMode({
          user: '',
          password: '',
          nodeEnv: 'production',
        }),
      ).toEqual({ kind: 'misconfigured' });
    });

    it('아이디나 비밀번호 중 하나만 설정되면 misconfigured 모드를 반환한다', () => {
      expect(
        resolveSwaggerAuthMode({
          user: 'swyp',
          password: '',
          nodeEnv: 'development',
        }),
      ).toEqual({ kind: 'misconfigured' });
      expect(
        resolveSwaggerAuthMode({
          user: '',
          password: 'secret',
          nodeEnv: 'development',
        }),
      ).toEqual({ kind: 'misconfigured' });
    });

    it('allowPublic이 true면 운영 환경이나 계정이 설정돼 있어도 open 모드를 반환한다', () => {
      expect(
        resolveSwaggerAuthMode({
          user: 'swyp',
          password: 'secret',
          nodeEnv: 'production',
          allowPublic: true,
        }),
      ).toEqual({ kind: 'open' });
    });
  });
});
