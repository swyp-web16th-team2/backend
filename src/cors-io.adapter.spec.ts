import type { INestApplication } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { CorsIoAdapter, isSocketOriginAllowed } from './cors-io.adapter.js';

describe('CorsIoAdapter', () => {
  it('Origin이 없거나 허용 목록에 포함된 요청만 WebSocket 핸드셰이크를 허용한다', () => {
    const allowed = [
      'http://localhost:5173',
      'https://swyp-web16th-team2.github.io',
    ];

    expect(isSocketOriginAllowed(undefined, allowed)).toBe(true);
    expect(isSocketOriginAllowed('http://localhost:5173', allowed)).toBe(true);
    expect(
      isSocketOriginAllowed('https://swyp-web16th-team2.github.io', allowed),
    ).toBe(true);
    expect(isSocketOriginAllowed('https://evil.example.com', allowed)).toBe(
      false,
    );
  });

  it('createIOServer에 CORS, allowRequest, connectionStateRecovery 옵션을 주입한다', () => {
    const fakeApp = {
      getHttpServer: vi.fn(),
    } as unknown as INestApplication;
    const adapter = new CorsIoAdapter(
      fakeApp,
      'http://localhost:5173,https://swyp-web16th-team2.github.io',
    );
    const superSpy = vi
      .spyOn(Object.getPrototypeOf(CorsIoAdapter.prototype), 'createIOServer')
      .mockReturnValue({ mocked: true });

    adapter.createIOServer(0);

    expect(superSpy).toHaveBeenCalledTimes(1);
    const passedOptions = superSpy.mock.calls[0]?.[1] as {
      cors?: { origin: string[]; credentials: boolean };
      connectionStateRecovery?: { maxDisconnectionDuration: number };
      allowRequest?: (
        req: IncomingMessage,
        callback: (err: string | null | undefined, success: boolean) => void,
      ) => void;
    };

    expect(passedOptions.cors).toEqual({
      origin: ['http://localhost:5173', 'https://swyp-web16th-team2.github.io'],
      credentials: true,
    });
    expect(passedOptions.connectionStateRecovery).toEqual({
      maxDisconnectionDuration: 120_000,
    });

    const allowCb = vi.fn();
    passedOptions.allowRequest?.(
      { headers: { origin: 'https://evil.example.com' } } as IncomingMessage,
      allowCb,
    );
    expect(allowCb).toHaveBeenCalledWith('Origin not allowed by CORS', false);

    const allowOkCb = vi.fn();
    passedOptions.allowRequest?.(
      {
        headers: { origin: 'https://swyp-web16th-team2.github.io' },
      } as IncomingMessage,
      allowOkCb,
    );
    expect(allowOkCb).toHaveBeenCalledWith(null, true);
  });

  it('CORS_ORIGINS가 * 와일드카드를 포함하면 cors.origin=true, credentials=false로 설정한다', () => {
    const fakeApp = {
      getHttpServer: vi.fn(),
    } as unknown as INestApplication;
    const adapter = new CorsIoAdapter(fakeApp, '*');
    const superSpy = vi
      .spyOn(Object.getPrototypeOf(CorsIoAdapter.prototype), 'createIOServer')
      .mockReturnValue({ mocked: true });

    adapter.createIOServer(0);

    const passedOptions = superSpy.mock.calls.at(-1)?.[1] as {
      cors?: { origin: boolean | string[]; credentials: boolean };
    };
    expect(passedOptions.cors).toEqual({
      origin: true,
      credentials: false,
    });
    expect(isSocketOriginAllowed('https://any.example.com', ['*'])).toBe(true);
  });
});
