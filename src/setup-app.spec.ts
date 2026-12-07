import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import { resolveTrustProxy, setupTrustProxy } from './setup-app.js';

describe('setupApp / resolveTrustProxy', () => {
  it('TRUST_PROXY가 비어 있으면 내부/사설 프록시 대역(loopback, linklocal, uniquelocal)만 신뢰한다', () => {
    expect(resolveTrustProxy(undefined)).toBe(
      'loopback, linklocal, uniquelocal',
    );
    expect(resolveTrustProxy('   ')).toBe('loopback, linklocal, uniquelocal');
  });

  it('TRUST_PROXY 숫자·boolean·커스텀 문자열을 알맞게 파싱한다', () => {
    expect(resolveTrustProxy('false')).toBe(false);
    expect(resolveTrustProxy('0')).toBe(false);
    expect(resolveTrustProxy('true')).toBe(true);
    expect(resolveTrustProxy('1')).toBe(1);
    expect(resolveTrustProxy('2')).toBe(2);
    expect(resolveTrustProxy('10.0.0.0/8')).toBe('10.0.0.0/8');
  });

  it('setupTrustProxy는 Express 인스턴스에 trust proxy 설정을 적용한다', () => {
    const set = vi.fn();
    const app = {
      getHttpAdapter: () => ({
        getInstance: () => ({ set }),
      }),
    } as unknown as INestApplication;

    setupTrustProxy(app, '2');

    expect(set).toHaveBeenCalledWith('trust proxy', 2);
  });
});
