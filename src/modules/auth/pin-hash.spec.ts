import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import { hashPin, verifyPin } from './pin-hash.js';

describe('pin-hash', () => {
  it('4자리 PIN을 scrypt 해시로 만들고 같은 PIN으로 검증할 수 있다', async () => {
    const hash = await hashPin('1234', {
      pepper: 'test-pepper',
      nodeEnv: 'test',
    });

    expect(hash).toMatch(/^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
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

  it('손상된 해시 문자열은 false를 반환한다', async () => {
    await expect(
      verifyPin('1234', 'invalid-hash', {
        pepper: 'test-pepper',
        nodeEnv: 'test',
      }),
    ).resolves.toBe(false);
  });

  it('운영(production)에서 PIN_PEPPER가 비어 있으면 503 PIN_PEPPER_NOT_CONFIGURED 예외를 던진다', async () => {
    const err = await hashPin('1234', {
      pepper: '',
      nodeEnv: 'production',
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect((err as AppException).getResponse()).toEqual({
      code: 'PIN_PEPPER_NOT_CONFIGURED',
      message: 'PIN 암호화 설정이 구성되지 않았습니다.',
    });
  });
});
