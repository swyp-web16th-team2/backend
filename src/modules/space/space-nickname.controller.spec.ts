import { describe, expect, it, vi } from 'vitest';
import { randomNicknameQuerySchema } from './dto/random-nickname.request.dto.js';
import { SpaceNicknameController } from './space-nickname.controller.js';
import type { SpaceNicknameService } from './space-nickname.service.js';

describe('SpaceNicknameController', () => {
  it('randomNicknameQuerySchema는 roomId 생략 및 유효한 UUID를 허용하고 잘못된 값은 거부한다', () => {
    expect(randomNicknameQuerySchema.parse({})).toEqual({
      roomId: undefined,
    });
    expect(
      randomNicknameQuerySchema.parse({
        roomId: '550e8400-e29b-41d4-a716-446655440000',
      }),
    ).toEqual({
      roomId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(() =>
      randomNicknameQuerySchema.parse({ roomId: 'not-a-uuid' }),
    ).toThrow();
    expect(() => randomNicknameQuerySchema.parse({ roomId: '' })).toThrow();
  });

  it('getRandomNickname은 서비스 결과에서 nickname 필드만 명시적으로 매핑해 반환한다', async () => {
    const generateNickname = vi.fn().mockResolvedValue({
      nickname: '신나는수달',
      internalDebug: 'should-not-leak',
    });
    const service = {
      generateNickname,
    } as unknown as SpaceNicknameService;

    const controller = new SpaceNicknameController(service);
    const response = await controller.getRandomNickname({
      roomId: '550e8400-e29b-41d4-a716-446655440000',
    });

    expect(generateNickname).toHaveBeenCalledWith(
      '550e8400-e29b-41d4-a716-446655440000',
    );
    expect(response).toEqual({ nickname: '신나는수달' });
    expect(Object.keys(response)).toEqual(['nickname']);
  });
});
