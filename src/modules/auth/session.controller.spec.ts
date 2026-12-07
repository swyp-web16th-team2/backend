import type { Request, Response } from 'express';
import { vi } from 'vitest';
import { SessionController } from './session.controller.js';
import type { SessionService } from './session.service.js';

describe('SessionController', () => {
  it('DELETE /api/session은 쿠키 토큰이 있으면 세션을 폐기하고 쿠키를 삭제한다', async () => {
    const revokeByRawToken = vi.fn().mockResolvedValue(undefined);
    const clearCookie = vi.fn();
    const controller = new SessionController({
      revokeByRawToken,
    } as unknown as SessionService);

    await controller.logout(
      { cookies: { swyp_session: 'raw-token' } } as unknown as Request,
      { clearCookie } as unknown as Response,
    );

    expect(revokeByRawToken).toHaveBeenCalledWith('raw-token');
    expect(clearCookie).toHaveBeenCalledWith(
      'swyp_session',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        path: '/api',
      }),
    );
  });

  it('DELETE /api/session은 쿠키가 없어도 DB 호출 없이 멱등하게 쿠키를 삭제한다', async () => {
    const revokeByRawToken = vi.fn().mockResolvedValue(undefined);
    const clearCookie = vi.fn();
    const controller = new SessionController({
      revokeByRawToken,
    } as unknown as SessionService);

    await controller.logout(
      { cookies: {} } as unknown as Request,
      { clearCookie } as unknown as Response,
    );

    expect(revokeByRawToken).toHaveBeenCalledWith('');
    expect(clearCookie).toHaveBeenCalledTimes(1);
  });
});
