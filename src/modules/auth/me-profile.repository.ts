import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { PrismaService } from '../../db/prisma.service.js';
import type {
  UpdatedMyProfile,
  UpdateMyProfileCommand,
} from './me-profile.entity.js';

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}

@Injectable()
export class MeProfileRepository {
  constructor(
    @Inject(TransactionHost)
    private readonly txHost: TransactionHost<
      TransactionalAdapterPrisma<PrismaService>
    >,
  ) {}

  async updateProfile(
    command: UpdateMyProfileCommand,
  ): Promise<UpdatedMyProfile | null> {
    // 동일 스페이스 내 닉네임 변경 경합을 직렬화하기 위해 공간 행을 잠근다.
    await this.txHost.tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "space" WHERE id = ${command.spaceId}::uuid FOR UPDATE
    `;

    const current = await this.txHost.tx.profile.findFirst({
      where: {
        id: command.profileId,
        spaceId: command.spaceId,
      },
      select: {
        id: true,
        spaceId: true,
        nickname: true,
        photoUrl: true,
        joinedAt: true,
      },
    });

    if (!current) {
      return null;
    }

    if (
      command.nickname !== undefined &&
      command.nickname !== current.nickname
    ) {
      const duplicate = await this.txHost.tx.profile.findFirst({
        where: {
          spaceId: command.spaceId,
          nickname: command.nickname,
          id: { not: command.profileId },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'NICKNAME_TAKEN',
          '이미 사용 중인 닉네임입니다.',
        );
      }
    }

    let updated: {
      id: string;
      spaceId: string;
      nickname: string;
      photoUrl: string | null;
      joinedAt: Date;
    };
    try {
      updated = await this.txHost.tx.profile.update({
        where: { id: current.id },
        data: {
          ...(command.nickname !== undefined
            ? { nickname: command.nickname }
            : {}),
          ...(command.photoUrl !== undefined
            ? { photoUrl: command.photoUrl }
            : {}),
        },
        select: {
          id: true,
          spaceId: true,
          nickname: true,
          photoUrl: true,
          joinedAt: true,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'NICKNAME_TAKEN',
          '이미 사용 중인 닉네임입니다.',
        );
      }
      throw error;
    }

    return {
      id: updated.id,
      spaceId: updated.spaceId,
      nickname: updated.nickname,
      photoUrl: updated.photoUrl,
      joinedAt: updated.joinedAt,
    };
  }
}
