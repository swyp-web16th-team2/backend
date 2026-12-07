import { createHash, randomBytes } from 'node:crypto';

const SESSION_TOKEN_BYTES = 32;

export function hashSessionToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateSessionToken(): {
  rawToken: string;
  tokenHash: string;
} {
  const rawToken = randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
  return {
    rawToken,
    tokenHash: hashSessionToken(rawToken),
  };
}
