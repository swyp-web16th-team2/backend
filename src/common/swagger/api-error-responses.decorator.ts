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
      'HttpOnly 세션 쿠키 발급 또는 슬라이딩 만료(7일, 최대 30일) 갱신 (`swyp_session=<token>; Path=/api; HttpOnly; SameSite=Lax; Secure`). 브라우저 요청 시 `credentials: "include"` 필수.',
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
      '브라우저에 저장된 `swyp_session` 쿠키 즉시 삭제 (`Path=/api; Max-Age=0`)',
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
        '분당 허용 요청 상한 횟수 (교차 출처에서는 Access-Control-Expose-Headers 미설정으로 JS에서 읽히지 않을 수 있음)',
      schema: { type: 'integer', example: limit },
    },
    'X-RateLimit-Remaining': {
      description:
        '현재 윈도우 내 남은 요청 가능 횟수 (교차 출처에서는 Access-Control-Expose-Headers 미설정으로 JS에서 읽히지 않을 수 있음)',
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
      summary: '잘못된 JSON 본문 형식 (BAD_REQUEST)',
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
  const headers: Record<string, HeaderObject> = {
    'Retry-After': {
      description:
        '재시도까지 대기할 권장 초(seconds). 교차 출처에서는 Access-Control-Expose-Headers 미설정으로 JS에서 읽히지 않을 수 있으므로 없으면 기본 대기 시간(60초)으로 폴백하세요.',
      schema: { type: 'integer', example: 60 },
    },
    'X-RateLimit-Limit': {
      description:
        '분당 허용 요청 상한 횟수 (교차 출처에서는 JS에서 읽히지 않을 수 있음)',
      schema: { type: 'integer', example: options.limit },
    },
    'X-RateLimit-Remaining': {
      description:
        '남은 요청 가능 횟수 (초과 시 `0`, 교차 출처에서는 JS에서 읽히지 않을 수 있음)',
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
