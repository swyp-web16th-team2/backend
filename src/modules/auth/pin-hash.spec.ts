import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import { hashPin, verifyPin } from './pin-hash.js';

describe('pin-hash', () => {
  it('4자리 PIN을 scrypt 해시로 만들고 같은 PIN으로 검증할 수 있다', async () => {
    const hash = await hashPin('1234', {
      pepper: 'test-pepper',
      nodeEnv: 'test',
    });

    expect(hash).toMatch(
      /^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/,
    );
    await expect(
      verifyPin('1234', hash, { pepper: 'test-pepper', nodeEnv: 'test' }),
    ).resolves.toBe(true);
    await expect(
      verifyPin('0000', hash, { pepper: 'test-pepper', nodeEnv: 'test' }),
    ).resolves.toBe(false);
  });

  it('같은 PIN이라도 매번 다른 salt로 다른 해시를 만든다', async () => {
    const hash1 = await hashPin('4829', {
      pepper: 'test-pepper',
      nodeEnv: 'test',
    });
    const hash2 = await hashPin('4829', {
      pepper: 'test-pepper',
      nodeEnv: 'test',
    });

    expect(hash1).not.toBe(hash2);
  });

  it('pepper가 다르면 검증에 실패한다', async () => {
    const hash = await hashPin('1234', { pepper: 'pepper-a', nodeEnv: 'test' });

    await expect(
      verifyPin('1234', hash, { pepper: 'pepper-b', nodeEnv: 'test' }),
    ).resolves.toBe(false);
  });

  it('손상된 해시 문자열이나 잘못된 scrypt 파라미터(2의 거듭제곱이 아닌 N 등)는 reject 대신 false를 반환한다', async () => {
    await expect(
      verifyPin('1234', 'invalid-hash', {
        pepper: 'test-pepper',
        nodeEnv: 'test',
      }),
    ).resolves.toBe(false);

    await expect(
      verifyPin('1234', 'scrypt$12345$8$1$c2FsdA$aGFzaA', {
        pepper: 'test-pepper',
        nodeEnv: 'test',
      }),
    ).resolves.toBe(false);

    await expect(
      verifyPin('1234', 'scrypt$4294967296$8$1$c2FsdA$aGFzaA', {
        pepper: 'test-pepper',
        nodeEnv: 'test',
      }),
    ).resolves.toBe(false);

    await expect(
      verifyPin('1234', 'scrypt$1e4$8$1$c2FsdA$aGFzaA', {
        pepper: 'test-pepper',
        nodeEnv: 'test',
      }),
    ).resolves.toBe(false);

    // N=1048576, r=64는 128*N*r > Node scrypt 기본 maxmem을 초과하므로 scrypt가 오류를 던지지만 false로 처리돼야 한다.
    await expect(
      verifyPin('1234', 'scrypt$1048576$64$1$c2FsdA$aGFzaA', {
        pepper: 'test-pepper',
        nodeEnv: 'test',
      }),
    ).resolves.toBe(false);
  });

  it('development 또는 test가 아닌 환경(production, staging, 미설정 등)에서 PIN_PEPPER가 비어 있으면 503을 던진다', async () => {
    for (const nodeEnv of ['production', 'staging', '', undefined] as const) {
      const err = await hashPin('1234', {
        pepper: '',
        nodeEnv,
      }).catch((e: unknown) => e);

      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).getStatus()).toBe(
        HttpStatus.SERVICE_UNAVAILABLE,
      );
      expect((err as AppException).getResponse()).toEqual({
        code: 'PIN_PEPPER_NOT_CONFIGURED',
        message: 'PIN 암호화 설정이 구성되지 않았습니다.',
      });
    }
  });

  it('development 환경에서는 PIN_PEPPER가 비어 있어도 개발용 fallback pepper로 동작한다', async () => {
    const hash = await hashPin('1234', {
      pepper: '',
      nodeEnv: 'development',
    });

    await expect(
      verifyPin('1234', hash, { pepper: '', nodeEnv: 'development' }),
    ).resolves.toBe(true);
  });
});
