import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiErrorResponse,
  ApiInternalServerErrorDocResponse,
  ApiMaskedServerErrorResponse,
  ApiRateLimitErrorResponse,
  ApiSessionUnauthorizedResponse,
  ApiValidationErrorResponse,
  rateLimitSuccessHeaders,
  SESSION_SET_COOKIE_HEADER,
} from '../../common/swagger/api-error-responses.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import {
  type NearbyPlacesQuery,
  nearbyPlacesQuerySchema,
} from './dto/nearby-places.request.dto.js';
import { NearbyPlacesResponseDto } from './dto/nearby-places.response.dto.js';
import {
  type PlaceSearchQuery,
  placeSearchQuerySchema,
} from './dto/place-search.request.dto.js';
import { PlaceSearchResponseDto } from './dto/place-search.response.dto.js';
import type { NearbyPlaceResult, PlaceSearchResult } from './place.entity.js';
import { PlaceService } from './place.service.js';

@ApiTags('Place')
@Controller('places')
export class PlaceController {
  constructor(private readonly placeService: PlaceService) {}

  @Get('search')
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'place-search', limit: 60, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '장소·역·지역 키워드 검색 (출발 위치 및 희망 장소 제안용)',
    description:
      '카카오 로컬 키워드 검색 API를 프록시해 출발 위치(`FEAT-014`)와 가고 싶은 특정 장소 제안(`FEAT-007`/`SPEC-008`)에서 바로 선택할 수 있는 표준 장소 목록을 반환합니다. 각 페이지에서 장소 이름에 검색어가 포함된 결과를 먼저 반환합니다. 이름이 일치하는 결과끼리와 그 외 결과끼리는 카카오 검색 순서를 유지합니다. 반환된 항목의 필드는 `PUT /api/spaces/:roomId/my-input` 요청 스펙과 호환됩니다.',
  })
  @ApiQuery({
    name: 'q',
    required: true,
    schema: {
      type: 'string',
      minLength: 1,
      maxLength: 100,
      example: '서울숲',
    },
    description: '장소·역·지역 검색어 (앞뒤 공백 제거 후 1~100자)',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    schema: {
      type: 'integer',
      minimum: 1,
      maximum: 45,
      default: 1,
      example: 1,
    },
    description: '페이지 번호 (정수 1~45, 기본 1)',
  })
  @ApiQuery({
    name: 'size',
    required: false,
    schema: {
      type: 'integer',
      minimum: 1,
      maximum: 15,
      default: 15,
      example: 15,
    },
    description: '페이지당 결과 수 (정수 1~15, 기본 15)',
  })
  @ApiOkResponse({
    description: '장소 검색 결과 목록 및 페이지 메타 정보',
    type: PlaceSearchResponseDto,
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(60),
    },
  })
  @ApiValidationErrorResponse({
    description:
      '검색어 누락 또는 잘못된 `page`/`size` 값 (`VALIDATION_ERROR`)',
    detailsExample: [{ field: 'q', reason: '검색어를 입력해 주세요.' }],
  })
  @ApiSessionUnauthorizedResponse()
  @ApiRateLimitErrorResponse({ limit: 60 })
  @ApiInternalServerErrorDocResponse()
  @ApiErrorResponse({
    status: 502,
    description:
      '카카오 로컬 검색 API 호출 실패 또는 5초 타임아웃 (`EXTERNAL_API_UNAVAILABLE`). 외부 API 장애는 5xx 마스킹 예외라 code·message가 그대로 내려옵니다. 화면은 공통 에러 화면을 그대로 써도 됩니다.',
    example: {
      code: 'EXTERNAL_API_UNAVAILABLE',
      message:
        '외부 지도 검색 서비스 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.',
    },
  })
  @ApiMaskedServerErrorResponse(
    503,
    '카카오 로컬 검색 API 키(`KAKAO_REST_API_KEY`) 누락 또는 세션 쿠키 설정(`SESSION_COOKIE_SAME_SITE`) 오류. HTTP 상태는 503이지만 5xx 마스킹 정책에 따라 본문 `code`는 `INTERNAL_SERVER_ERROR`로 내려옵니다.',
  )
  async searchPlaces(
    @Query(new ZodValidationPipe(placeSearchQuerySchema))
    query: PlaceSearchQuery,
  ): Promise<PlaceSearchResponseDto> {
    const result = await this.placeService.searchPlaces({
      q: query.q,
      page: query.page,
      size: query.size,
    });
    return this.toResponseDto(result);
  }

  @Get('nearby')
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'place-nearby', limit: 30, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary:
      '기준 좌표 주변 추천 장소 조회 (확정 장소 주변 추천·후보 둘러보기용)',
    description:
      '카카오 로컬 카테고리 검색으로 기준 좌표 반경 800m(도보 약 10분) 안의 식당·카페·놀거리(관광명소+문화시설)를 가까운 순으로 반환합니다(`FEAT-026`). `ALL`은 네 카테고리를 합쳐 거리순으로 정렬합니다. 카카오 운영정책에 따라 결과를 저장·캐싱하지 않고 매번 실시간으로 조회합니다. 서울 범위 좌표만 허용합니다.',
  })
  @ApiQuery({
    name: 'lat',
    required: true,
    schema: {
      type: 'number',
      minimum: 37.41,
      maximum: 37.72,
      example: 37.5444,
    },
    description: '기준 위도 (서울 범위 37.41~37.72)',
  })
  @ApiQuery({
    name: 'lng',
    required: true,
    schema: {
      type: 'number',
      minimum: 126.73,
      maximum: 127.27,
      example: 127.0374,
    },
    description: '기준 경도 (서울 범위 126.73~127.27)',
  })
  @ApiQuery({
    name: 'category',
    required: false,
    schema: {
      type: 'string',
      enum: ['ALL', 'FOOD', 'CAFE', 'PLAY'],
      default: 'ALL',
      example: 'ALL',
    },
    description:
      '카테고리 (ALL: 전체, FOOD: 식당, CAFE: 카페, PLAY: 놀거리=관광명소+문화시설, 기본 ALL)',
  })
  @ApiOkResponse({
    description: '주변 장소 목록 (반경 안에 장소가 없으면 `items: []`)',
    type: NearbyPlacesResponseDto,
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(30),
    },
  })
  @ApiValidationErrorResponse({
    description:
      '좌표 누락·서울 범위 밖 좌표 또는 잘못된 `category` (`VALIDATION_ERROR`)',
    detailsExample: [
      { field: 'lat', reason: '서울 지역 좌표만 조회할 수 있습니다.' },
    ],
  })
  @ApiSessionUnauthorizedResponse()
  @ApiRateLimitErrorResponse({ limit: 30 })
  @ApiInternalServerErrorDocResponse()
  @ApiErrorResponse({
    status: 502,
    description:
      '카카오 로컬 카테고리 검색 API 호출 실패 또는 5초 타임아웃 (`EXTERNAL_API_UNAVAILABLE`). 외부 API 장애는 5xx 마스킹 예외라 code·message가 그대로 내려옵니다. 화면은 공통 에러 화면을 그대로 써도 됩니다.',
    example: {
      code: 'EXTERNAL_API_UNAVAILABLE',
      message:
        '외부 지도 검색 서비스 호출에 실패했습니다. 잠시 후 다시 시도해 주세요.',
    },
  })
  @ApiMaskedServerErrorResponse(
    503,
    '카카오 로컬 검색 API 키(`KAKAO_REST_API_KEY`) 누락 또는 세션 쿠키 설정(`SESSION_COOKIE_SAME_SITE`) 오류. HTTP 상태는 503이지만 5xx 마스킹 정책에 따라 본문 `code`는 `INTERNAL_SERVER_ERROR`로 내려옵니다.',
  )
  async searchNearby(
    @Query(new ZodValidationPipe(nearbyPlacesQuerySchema))
    query: NearbyPlacesQuery,
  ): Promise<NearbyPlacesResponseDto> {
    const result = await this.placeService.searchNearby({
      latitude: query.lat,
      longitude: query.lng,
      category: query.category,
    });
    return this.toNearbyResponseDto(result);
  }

  private toNearbyResponseDto(
    result: NearbyPlaceResult,
  ): NearbyPlacesResponseDto {
    return {
      radiusM: result.radiusM,
      totalCount: result.totalCount,
      items: result.items.map((item) => ({
        externalPlaceId: item.externalPlaceId,
        name: item.name,
        category: item.category,
        categoryDetail: item.categoryDetail,
        address: item.address,
        phone: item.phone,
        latitude: item.latitude,
        longitude: item.longitude,
        distanceM: item.distanceM,
        walkMinutes: item.walkMinutes,
        kakaoPlaceUrl: item.kakaoPlaceUrl,
      })),
    };
  }

  private toResponseDto(result: PlaceSearchResult): PlaceSearchResponseDto {
    return {
      items: result.items.map((item) => ({
        externalPlaceId: item.externalPlaceId,
        name: item.name,
        address: item.address,
        district: item.district,
        category: item.category,
        subwayLine: item.subwayLine,
        latitude: item.latitude,
        longitude: item.longitude,
      })),
      meta: {
        page: result.meta.page,
        size: result.meta.size,
        totalCount: result.meta.totalCount,
        isEnd: result.meta.isEnd,
      },
    };
  }
}
