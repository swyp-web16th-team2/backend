import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Req,
  Res,
} from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  clearSessionCookie,
  extractSessionToken,
} from './session-cookie.js';
import { SessionService } from './session.service.js';

@ApiTags('Auth')
@Controller('session')
export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '로그아웃 (세션 종료)',
    description:
      '현재 swyp_session 쿠키의 세션을 서버에서 폐기하고 쿠키를 삭제합니다. 세션이 없어도 204로 멱등하게 응답합니다.',
  })
  @ApiNoContentResponse({
    description: '세션 폐기 및 쿠키 삭제 완료',
  })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const rawToken = extractSessionToken(req);
    await this.sessionService.revokeByRawToken(rawToken);
    clearSessionCookie(res);
  }
}
