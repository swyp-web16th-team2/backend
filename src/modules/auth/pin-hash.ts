import {
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const MAX_SCRYPT_N = 1_048_576;
const MAX_SCRYPT_R = 64;
const MAX_SCRYPT_P = 16;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;
const DEV_FALLBACK_PEPPER = 'swyp-dev-pin-pepper';
const DEV_NODE_ENVS = new Set(['development', 'test']);

export interface PinHashOptions {
  pepper?: string;
  nodeEnv?: string;
}

function resolvePepper(options?: PinHashOptions): string {
  const configured =
    options && 'pepper' in options
      ? (options.pepper ?? '')
      : (process.env.PIN_PEPPER ?? '');
  if (configured.length > 0) {
    return configured;
  }

  const nodeEnv =
    options && 'nodeEnv' in options ? options.nodeEnv : process.env.NODE_ENV;
  if (nodeEnv !== undefined && DEV_NODE_ENVS.has(nodeEnv)) {
    return DEV_FALLBACK_PEPPER;
  }

  throw new AppException(
    HttpStatus.SERVICE_UNAVAILABLE,
    'PIN_PEPPER_NOT_CONFIGURED',
    'PIN 암호화 설정이 구성되지 않았습니다.',
  );
}

function isPowerOfTwo(value: number): boolean {
  return (
    Number.isSafeInteger(value) &&
    value > 1 &&
    value <= MAX_SCRYPT_N &&
    (value & (value - 1)) === 0
  );
}

function deriveKey(
  secret: Buffer,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(secret, salt, keylen, options, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

function applyPepper(pin: string, pepper: string): Buffer {
  return createHmac('sha256', pepper).update(pin, 'utf8').digest();
}

export async function hashPin(
  pin: string,
  options?: PinHashOptions,
): Promise<string> {
  const pepper = resolvePepper(options);
  const salt = randomBytes(SALT_BYTES);
  const derived = await deriveKey(applyPepper(pin, pepper), salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });

  return [
    'scrypt',
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString('base64url'),
    derived.toString('base64url'),
  ].join('$');
}

export async function verifyPin(
  pin: string,
  storedHash: string,
  options?: PinHashOptions,
): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }

  if (
    !/^\d+$/.test(parts[1]) ||
    !/^\d+$/.test(parts[2]) ||
    !/^\d+$/.test(parts[3])
  ) {
    return false;
  }

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (
    !isPowerOfTwo(n) ||
    !Number.isSafeInteger(r) ||
    r <= 0 ||
    r > MAX_SCRYPT_R ||
    !Number.isSafeInteger(p) ||
    p <= 0 ||
    p > MAX_SCRYPT_P
  ) {
    return false;
  }

  const salt = Buffer.from(parts[4], 'base64url');
  const expected = Buffer.from(parts[5], 'base64url');
  if (salt.length === 0 || expected.length === 0) {
    return false;
  }

  const pepper = resolvePepper(options);
  let actual: Buffer;
  try {
    actual = await deriveKey(applyPepper(pin, pepper), salt, expected.length, {
      N: n,
      r,
      p,
    });
  } catch {
    return false;
  }

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
