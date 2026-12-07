import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AppException } from '../../common/exceptions/app.exception.js';
import { nicknameSchema } from './dto/space-validation.js';
import { SpaceNicknameService } from './space-nickname.service.js';
import type { SpaceRepository } from './space.repository.js';

describe('SpaceNicknameService', () => {
  it('roomId가 없으면 저장소를 조회하지 않고 유효한 랜덤 닉네임을 반환한다', async () => {
    const findProfileNicknamesBySpaceId = vi.fn();
    const repo = {
      findProfileNicknamesBySpaceId,
    } as unknown as SpaceRepository;

    const service = new SpaceNicknameService(repo);
    const result = await service.generateNickname();

    expect(findProfileNicknamesBySpaceId).not.toHaveBeenCalled();
    expect(nicknameSchema.safeParse(result.nickname).success).toBe(true);
  });

  it('roomId가 주어지면 해당 공간의 기존 닉네임을 제외하고 랜덤 닉네임을 반환한다', async () => {
    const findProfileNicknamesBySpaceId = vi
      .fn()
      .mockResolvedValue(['행복한수달', '신나는판다']);
    const repo = {
      findProfileNicknamesBySpaceId,
    } as unknown as SpaceRepository;

    const service = new SpaceNicknameService(repo);
    const result = await service.generateNickname(
      '550e8400-e29b-41d4-a716-446655440000',
    );

    expect(findProfileNicknamesBySpaceId).toHaveBeenCalledWith(
      '550e8400-e29b-41d4-a716-446655440000',
    );
    expect(['행복한수달', '신나는판다']).not.toContain(result.nickname);
    expect(nicknameSchema.safeParse(result.nickname).success).toBe(true);
  });

  it('존재하지 않는 roomId면 404 SPACE_NOT_FOUND 예외를 던진다', async () => {
    const findProfileNicknamesBySpaceId = vi.fn().mockResolvedValue(null);
    const repo = {
      findProfileNicknamesBySpaceId,
    } as unknown as SpaceRepository;

    const service = new SpaceNicknameService(repo);

    const err = await service
      .generateNickname('550e8400-e29b-41d4-a716-446655440000')
      .catch((error: unknown) => error);

    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect((err as AppException).getResponse()).toMatchObject({
      code: 'SPACE_NOT_FOUND',
    });
  });
});
