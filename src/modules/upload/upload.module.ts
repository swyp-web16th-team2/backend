import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js';
import { SupabaseStorageService } from './supabase-storage.service.js';
import { UploadController } from './upload.controller.js';

@Module({
  controllers: [UploadController],
  providers: [SupabaseStorageService, RateLimitGuard],
})
export class UploadModule {}
