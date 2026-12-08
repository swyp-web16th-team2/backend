import { Transactional } from '@nestjs-cls/transactional';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import type {
  UpdatedMyProfile,
  UpdateMyProfileCommand,
} from './me-profile.entity.js';
import { MeProfileRepository } from './me-profile.repository.js';

@Injectable()
export class MeProfileService {
  constructor(private readonly meProfileRepository: MeProfileRepository) {}

  @Transactional()
  async updateMyProfile(
    command: UpdateMyProfileCommand,
  ): Promise<UpdatedMyProfile> {
    const updated = await this.meProfileRepository.updateProfile(command);
    if (!updated) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '인증이 필요합니다.',
      );
    }
    return updated;
  }
}
