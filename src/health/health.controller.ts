import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { HealthDegradedException } from '../common/exceptions/app.exception.js';
import { DbHealthService } from '../db/db-health.service.js';
import { RedisService } from '../redis/redis.service.js';

const TIMEOUT_MS = 2000;

type State = 'up' | 'down';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  // 점검이 끝나기 전까지 이름을 기억한다. 연결이 멈춘 동안 /health가 반복 호출돼도 쿼리가 쌓이지 않게 하려는 것이다.
  private readonly running = new Set<string>();
  // 같은 순간에 들어온 요청들이 한 번의 점검 결과를 같이 쓰게 한다.
  private readonly shared = new Map<string, Promise<State>>();

  constructor(
    private readonly db: DbHealthService,
    private readonly redis: RedisService,
  ) {}

  private probe(name: string, check: () => Promise<unknown>): Promise<State> {
    const inFlight = this.shared.get(name);
    if (inFlight) return inFlight;
    // 이전 점검이 시간 제한을 넘기고도 아직 끝나지 않았다 = 연결이 멈춘 것. 새 점검을 시작하지 않고 바로 down으로 답한다.
    if (this.running.has(name)) return Promise.resolve('down');

    this.running.add(name);
    const done = Promise.resolve()
      .then(check)
      .then(
        () => 'up' as const,
        () => 'down' as const,
      )
      .finally(() => this.running.delete(name));
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<State>((resolve) => {
      timer = setTimeout(() => resolve('down'), TIMEOUT_MS);
    });
    const result = Promise.race([done, timeout]).finally(() => {
      clearTimeout(timer);
      this.shared.delete(name);
    });
    this.shared.set(name, result);
    return result;
  }

  @Get()
  @ApiOperation({
    summary: '헬스 체크',
    description:
      'DB와 Redis 연결 상태를 각 2초 타임아웃으로 확인합니다. 전역 `/api` 접두사 제외 경로(`GET /health`)이며, 이 엔드포인트의 `503` 응답만 예외적으로 공통 `ErrorResponseDto`가 아닌 프로브 원형(`{ status: "degraded", db, redis }`)을 그대로 반환합니다.',
  })
  @ApiOkResponse({
    description: 'DB와 Redis가 모두 정상인 경우',
    schema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['ok'],
          example: 'ok',
          description: '전체 헬스 상태 (`ok`)',
        },
        db: {
          type: 'string',
          enum: ['up'],
          example: 'up',
          description: 'PostgreSQL 연결 상태 (`up`)',
        },
        redis: {
          type: 'string',
          enum: ['up'],
          example: 'up',
          description: 'Redis 연결 상태 (`up`)',
        },
      },
      required: ['status', 'db', 'redis'],
    },
  })
  @ApiServiceUnavailableResponse({
    description:
      'DB 또는 Redis 연결에 문제가 있는 경우 (유일하게 공통 에러 포맷 `{ code, message }` 대신 프로브 원형을 유지합니다)',
    schema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['degraded'],
          example: 'degraded',
          description: '전체 헬스 상태 (`degraded`)',
        },
        db: {
          type: 'string',
          enum: ['up', 'down'],
          example: 'up',
          description: 'PostgreSQL 연결 상태 (`up` 또는 `down`)',
        },
        redis: {
          type: 'string',
          enum: ['up', 'down'],
          example: 'down',
          description: 'Redis 연결 상태 (`up` 또는 `down`)',
        },
      },
      required: ['status', 'db', 'redis'],
    },
  })
  async check() {
    const [db, redis] = await Promise.all([
      this.probe('db', () => this.db.ping()),
      this.probe('redis', async () => {
        // 주소가 없으면 연결을 시도하지 않는다(재연결·DNS 조회·경고 로그가 계속 생기는 것을 막는다).
        if (!this.redis.configured)
          throw new Error('REDIS_URL이 설정되지 않았습니다');
        if ((await this.redis.ping()) !== 'PONG')
          throw new Error('PONG이 아님');
      }),
    ]);
    const body = {
      status: db === 'up' && redis === 'up' ? 'ok' : 'degraded',
      db,
      redis,
    };
    if (body.status !== 'ok') throw new HealthDegradedException(body);
    return body;
  }
}
