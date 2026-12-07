import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service.js';
import { ApiInternalServerErrorDocResponse } from './common/swagger/api-error-responses.decorator.js';

@ApiTags('App')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({
    summary: '루트 확인',
    description:
      '서버 동작 여부 확인용 루트 엔드포인트입니다. 전역 `/api` 접두사 제외 경로(`GET /`)입니다.',
  })
  @ApiOkResponse({
    description: '서버 정상 응답 (text/html 또는 문자열)',
    schema: { type: 'string', example: 'Hello World!' },
  })
  @ApiInternalServerErrorDocResponse()
  getHello(): string {
    return this.appService.getHello();
  }
}
