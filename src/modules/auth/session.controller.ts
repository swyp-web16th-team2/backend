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
  ApiCookieConfigServiceUnavailableResponse,
  ApiInternalServerErrorDocResponse,
  SESSION_CLEAR_COOKIE_HEADER,
} from '../../common/swagger/api-error-responses.decorator.js';
import {
  clearSessionCookie,
  extractOriginHeader,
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
      '현재 `swyp_session` 쿠키의 세션을 서버에서 폐기하고 쿠키를 삭제합니다. 브라우저 쿠키 삭제가 반영되도록 `credentials: "include"` / `withCredentials: true`로 호출하세요. 쿠키가 없거나 이미 만료·폐기된 상태여도 정상 쿠키 설정에서는 401 없이 204 No Content로 멱등하게 응답합니다.',
  })
  @ApiNoContentResponse({
    description: '세션 폐기 및 `swyp_session` 쿠키 삭제 완료 (응답 본문 없음)',
    headers: SESSION_CLEAR_COOKIE_HEADER,
  })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const rawToken = extractSessionToken(req);
    await this.sessionService.revokeByRawToken(rawToken);
    clearSessionCookie(res, { origin: extractOriginHeader(req) });
  }
}
