import { createHash, timingSafeEqual } from 'node:crypto';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function safeEqual(actual: string, expected: string): boolean {
  return timingSafeEqual(sha256(actual), sha256(expected));
}

export function isValidBasicAuth(
  authorizationHeader: string | undefined,
  expectedUser: string,
  expectedPassword: string,
): boolean {
  if (typeof authorizationHeader !== 'string') {
    return false;
  }

  const match = /^Basic\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) {
    return false;
  }

  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const separatorIndex = decoded.indexOf(':');
  if (separatorIndex === -1) {
    return false;
  }

  const user = decoded.slice(0, separatorIndex);
  const password = decoded.slice(separatorIndex + 1);
  const userMatches = safeEqual(user, expectedUser);
  const passwordMatches = safeEqual(password, expectedPassword);
  return userMatches && passwordMatches;
}
