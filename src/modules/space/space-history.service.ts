import { Injectable } from '@nestjs/common';
import type { SpaceHistoryResult } from './space-history.entity.js';
import { SpaceHistoryRepository } from './space-history.repository.js';

@Injectable()
export class SpaceHistoryService {
  constructor(
    private readonly spaceHistoryRepository: SpaceHistoryRepository,
  ) {}

  async getHistory(spaceId: string): Promise<SpaceHistoryResult> {
    return this.spaceHistoryRepository.findHistoryBySpaceId(spaceId);
  }
}
