import {
  HttpException,
  type HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';

export interface ErrorDetail {
  field: string;
  reason: string;
}

export interface ErrorResponseBody {
  code: string;
  message: string;
  details?: ErrorDetail[];
}

export class AppException extends HttpException {
  readonly retryAfterSeconds?: number;

  constructor(
    status: HttpStatus | number,
    code: string,
    message: string,
    details?: ErrorDetail[],
    options?: { retryAfterSeconds?: number },
  ) {
    const body: ErrorResponseBody =
      details && details.length > 0
        ? { code, message, details }
        : { code, message };
    super(body, status);
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

// HealthController만 던진다. 필터는 경로가 아니라 이 타입으로 프로브 응답 원형을 유지한다(/health/, /Health 도 같은 핸들러로 온다).
export class HealthDegradedException extends ServiceUnavailableException {}
