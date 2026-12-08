import { applyDecorators } from '@nestjs/common';
import {
  ApiResponse,
  type ApiResponseExamples,
  type ApiResponseOptions,
  type HeaderObject,
} from '@nestjs/swagger';
import type {
  ErrorDetail,
  ErrorResponseBody,
} from '../exceptions/app.exception.js';
import { ErrorResponseDto } from './error-response.dto.js';

export const SESSION_SET_COOKIE_HEADER: Record<string, HeaderObject> = {
  'Set-Cookie': {
    description:
      'HttpOnly 세션 쿠키 발급 또는 슬라이딩 만료(`min(현재 + 7일, 최초 생성 + 30일)`) 갱신 (`swyp_session=<token>; Path=/api; HttpOnly; SameSite=Lax; Secure`). `Secure`는 `SameSite=None`이거나 `NODE_ENV`가 미설정 또는 `development`·`test` 외인 경우 자동 적용됩니다. 브라우저 요청 시 `credentials: "include"` 필수. 인증 가드가 성공한 뒤 후속 오류(400·403·404·409·429·500)가 발생해도 이미 갱신된 `Set-Cookie`가 함께 내려갈 수 있습니다.',
    schema: {
      type: 'string',
      example:
        'swyp_session=...; Max-Age=604800; Path=/api; HttpOnly; SameSite=Lax; Secure',
    },
  },
};

export const SESSION_CLEAR_COOKIE_HEADER: Record<string, HeaderObject> = {
  'Set-Cookie': {
    description:
      '브라우저에 저장된 `swyp_session` 쿠키 즉시 삭제 (Express `res.clearCookie` 동작: `Path=/api`와 과거 `Expires=Thu, 01 Jan 1970 00:00:00 GMT` 설정, `Max-Age` 미포함)',
    schema: {
      type: 'string',
      example:
        'swyp_session=; Path=/api; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax',
    },
  },
};

export function rateLimitSuccessHeaders(
  limit: number,
): Record<string, HeaderObject> {
  return {
    'X-RateLimit-Limit': {
      description:
        '분당 허용 요청 상한 횟수 (가드 통과 후 발생한 4xx/5xx 응답에도 포함되며, 가드 이전 파싱 오류에는 미포함. 스킴·호스트·포트가 완전히 동일한 출처이거나 프록시 노출 설정이 없으면 교차 출처 JS에서 읽히지 않을 수 있음)',
      schema: { type: 'integer', example: limit },
    },
    'X-RateLimit-Remaining': {
      description:
        '현재 윈도우 내 남은 요청 가능 횟수 (가드 통과 후 발생한 4xx/5xx 응답에도 포함되며, 가드 이전 파싱 오류에는 미포함. 교차 출처 JS에서는 읽히지 않을 수 있음)',
      schema: { type: 'integer', example: Math.max(0, limit - 1) },
    },
  };
}

export interface ApiErrorResponseOptions {
  status: number;
  description: string;
  example?: ErrorResponseBody;
  examples?: Record<string, ApiResponseExamples>;
  headers?: Record<string, HeaderObject>;
}

export function ApiErrorResponse(
  options: ApiErrorResponseOptions,
): MethodDecorator {
  const common = {
    status: options.status,
    description: options.description,
    type: ErrorResponseDto,
    ...(options.headers ? { headers: options.headers } : {}),
  };

  const responseOptions: ApiResponseOptions = options.examples
    ? { ...common, examples: options.examples }
    : options.example
      ? { ...common, example: options.example }
      : common;

  return applyDecorators(ApiResponse(responseOptions));
}

export interface ApiValidationErrorResponseOptions {
  description?: string;
  detailsExample: ErrorDetail[];
  includeMalformedJson?: boolean;
}

export function ApiValidationErrorResponse(
  options: ApiValidationErrorResponseOptions,
): MethodDecorator {
  const examples: Record<string, ApiResponseExamples> = {
    validationError: {
      summary: '요청 값 검증 실패 (VALIDATION_ERROR)',
      value: {
        code: 'VALIDATION_ERROR',
        message: '입력값이 올바르지 않습니다.',
        details: options.detailsExample,
      } satisfies ErrorResponseBody,
    },
  };

  if (options.includeMalformedJson) {
    examples.malformedJson = {
      summary:
        '잘못된 JSON 본문 형식 (BAD_REQUEST, Node/파서 버전에 따라 영어 메시지 문구가 달라질 수 있음)',
      value: {
        code: 'BAD_REQUEST',
        message: "Expected property name or '}' in JSON at position 1",
      } satisfies ErrorResponseBody,
    };
  }

  return ApiErrorResponse({
    status: 400,
    description:
      options.description ??
      '입력값 검증 실패 (`VALIDATION_ERROR`, `details` 포함)' +
        (options.includeMalformedJson
          ? ' 또는 잘못된 JSON 본문 형식 (`BAD_REQUEST`)'
          : ''),
    examples,
  });
}

export function ApiSessionUnauthorizedResponse(): MethodDecorator {
  return ApiErrorResponse({
    status: 401,
    description:
      '세션 쿠키가 없거나 만료·폐기된 경우 (`UNAUTHENTICATED`). 응답과 함께 `Set-Cookie`로 무효 쿠키를 즉시 삭제합니다.',
    headers: SESSION_CLEAR_COOKIE_HEADER,
    examples: {
      missingCookie: {
        summary: '세션 쿠키 누락',
        value: {
          code: 'UNAUTHENTICATED',
          message: '인증이 필요합니다.',
        } satisfies ErrorResponseBody,
      },
      expiredOrInvalid: {
        summary: '세션 만료 또는 무효(폐기됨)',
        value: {
          code: 'UNAUTHENTICATED',
          message: '세션이 만료되었거나 유효하지 않습니다.',
        } satisfies ErrorResponseBody,
      },
    },
  });
}

export function ApiSpaceForbiddenResponse(): MethodDecorator {
  return ApiErrorResponse({
    status: 403,
    description:
      '현재 세션이 요청한 `:roomId` 모임 공간에 속하지 않음 (`SPACE_ACCESS_DENIED`). 다른 모임 공간의 쿠키로 접근한 경우입니다.',
    example: {
      code: 'SPACE_ACCESS_DENIED',
      message: '해당 모임 공간에 속한 프로필이 아닙니다.',
    },
  });
}

export interface ApiRateLimitErrorResponseOptions {
  limit: number;
  extraExamples?: Record<string, ApiResponseExamples>;
  description?: string;
}

export function ApiRateLimitErrorResponse(
  options: ApiRateLimitErrorResponseOptions,
): MethodDecorator {
  const hasExtraLimit = Boolean(options.extraExamples);
  const headers: Record<string, HeaderObject> = {
    'Retry-After': {
      description: hasExtraLimit
        ? '재시도까지 대기할 권장 초(seconds). IP 제한 초과(`TOO_MANY_REQUESTS`) 시 IP 윈도우 잔여 초, PIN 잠금(`PIN_ATTEMPTS_EXCEEDED`) 시 PIN 잠금 잔여 초(최대 60초)가 내려옵니다. 교차 출처에서는 Access-Control-Expose-Headers 미설정으로 JS에서 읽히지 않을 수 있으므로 없으면 기본 대기 시간(60초)으로 폴백하세요.'
        : '재시도까지 대기할 권장 초(seconds). 스킴·호스트·포트가 완전히 동일한 출처가 아니면 Access-Control-Expose-Headers 미설정으로 JS에서 읽히지 않을 수 있으므로 없으면 기본 대기 시간(60초)으로 폴백하세요.',
      schema: { type: 'integer', example: 60 },
    },
    'X-RateLimit-Limit': {
      description:
        'IP 기준 분당 허용 요청 상한 횟수 (스킴·호스트·포트가 다르거나 프록시 노출 설정이 없으면 교차 출처 JS에서 읽히지 않을 수 있음)',
      schema: { type: 'integer', example: options.limit },
    },
    'X-RateLimit-Remaining': {
      description: hasExtraLimit
        ? 'IP 기준 남은 요청 가능 횟수. IP 제한 초과(`TOO_MANY_REQUESTS`)일 때만 `0`이며, IP 한도 내에서 `PIN_ATTEMPTS_EXCEEDED`가 먼저 발생하면 남은 IP 잔여량(예: 새 IP 버킷 6번째 요청이면 `14`)이 그대로 내려옵니다.'
        : '남은 요청 가능 횟수 (`TOO_MANY_REQUESTS` 초과 시 `0`, 교차 출처 JS에서는 읽히지 않을 수 있음)',
      schema: { type: 'integer', example: 0 },
    },
  };

  const tooManyRequestsValue: ErrorResponseBody = {
    code: 'TOO_MANY_REQUESTS',
    message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
  };

  if (options.extraExamples) {
    return ApiErrorResponse({
      status: 429,
      description:
        options.description ??
        '요청 횟수 제한 초과 (`TOO_MANY_REQUESTS`) 또는 추가 제한 초과',
      headers,
      examples: {
        ...options.extraExamples,
        tooManyRequests: {
          summary: 'IP 요청 횟수 제한 초과 (TOO_MANY_REQUESTS)',
          value: tooManyRequestsValue,
        },
      },
    });
  }

  return ApiErrorResponse({
    status: 429,
    description:
      options.description ??
      `IP 기준 분당 ${options.limit}회 요청 횟수 제한 초과 (TOO_MANY_REQUESTS)`,
    headers,
    example: tooManyRequestsValue,
  });
}

export function ApiInternalServerErrorDocResponse(): MethodDecorator {
  return ApiErrorResponse({
    status: 500,
    description:
      '예상치 못한 서버 내부 오류 또는 DB 일시 장애. 보안상 내부 오류 메시지는 숨기고 항상 동일한 코드/메시지로 마스킹합니다.',
    example: {
      code: 'INTERNAL_SERVER_ERROR',
      message: '일시적인 오류가 발생했습니다.',
    },
  });
}

export function ApiMaskedServerErrorResponse(
  status: 502 | 503,
  description: string,
): MethodDecorator {
  return ApiErrorResponse({
    status,
    description,
    example: {
      code: 'INTERNAL_SERVER_ERROR',
      message: '일시적인 오류가 발생했습니다.',
    },
  });
}

export function ApiCookieConfigServiceUnavailableResponse(
  includePinPepper = false,
): MethodDecorator {
  const description = includePinPepper
    ? '서버 보안 설정 오류 (`SESSION_COOKIE_SAME_SITE` 값 오류 또는 비개발 환경 `PIN_PEPPER` 누락). HTTP 상태는 503이지만 5xx 마스킹 정책에 따라 본문 `code`는 `INTERNAL_SERVER_ERROR`로 내려옵니다.'
    : '서버 세션 쿠키 설정 오류 (`SESSION_COOKIE_SAME_SITE` 값이 `lax`/`strict`/`none` 외의 잘못된 값). HTTP 상태는 503이지만 5xx 마스킹 정책에 따라 본문 `code`는 `INTERNAL_SERVER_ERROR`로 내려옵니다.';
  return ApiMaskedServerErrorResponse(503, description);
}
