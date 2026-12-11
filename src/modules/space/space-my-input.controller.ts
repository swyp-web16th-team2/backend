import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  ApiCookieConfigServiceUnavailableResponse,
  ApiErrorResponse,
  ApiInternalServerErrorDocResponse,
  ApiRateLimitErrorResponse,
  ApiSessionUnauthorizedResponse,
  ApiSpaceForbiddenResponse,
  ApiValidationErrorResponse,
  rateLimitSuccessHeaders,
  SESSION_SET_COOKIE_HEADER,
} from '../../common/swagger/api-error-responses.decorator.js';
import type { AuthenticatedSession } from '../auth/auth.entity.js';
import { CurrentSession } from '../auth/current-session.decorator.js';
import { SessionAuthGuard } from '../auth/session-auth.guard.js';
import { assertSpaceMembership } from './assert-space-membership.js';
import { roomIdParamSchema } from './dto/create-space.request.dto.js';
import {
  type UpsertMyInputRequestBody,
  upsertMyInputRequestSchema,
} from './dto/my-input.request.dto.js';
import { MyInputResponseDto } from './dto/my-input.response.dto.js';
import type { MyInputResult } from './space-my-input.entity.js';
import { SpaceMyInputService } from './space-my-input.service.js';

@ApiTags('Space')
@Controller('spaces/:roomId/my-input')
export class SpaceMyInputController {
  constructor(private readonly spaceMyInputService: SpaceMyInputService) {}

  @Get()
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-my-input-get', limit: 60, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '내 출발 위치·오늘의 취향·희망 장소 제안 조회',
    description:
      '현재 로그인된 프로필의 최신 모임 입력 상태(출발 위치, 취향 1~3개, 희망 장소 제안)와 모임 전체 완료 인원 수(`progress`)를 조회합니다. 해당 모임 공간에 속한 유효한 `swyp_session` 쿠키(`credentials: "include"`)가 필요합니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '내 입력 정보 조회 성공 (미입력·제안 포함·건너뛰기 상태 구분)',
    type: MyInputResponseDto,
    examples: {
      notSubmittedYet: {
        summary:
          '최초 미입력 상태 (progress에 다른 참여자 완료 수는 반영될 수 있음)',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          meetingStatus: 'COLLECTING',
          completed: false,
          startingPoint: null,
          tastes: [],
          tasteCompletedAt: null,
          proposedPlace: null,
          placeProposalSkipped: false,
          placeProposalCompletedAt: null,
          progress: {
            expectedMembers: 4,
            completedMembers: 1,
          },
        },
      },
      completedWithPlace: {
        summary: '출발지·취향·희망 장소 제안 모두 저장된 상태',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          meetingStatus: 'COLLECTING',
          completed: true,
          startingPoint: {
            name: '강남역',
            address: '서울 강남구 강남대로 396',
            latitude: 37.4979,
            longitude: 127.0276,
            completedAt: '2026-12-07T06:05:00.000Z',
          },
          tastes: ['맛집', '카페', '야경'],
          tasteCompletedAt: '2026-12-07T06:05:00.000Z',
          proposedPlace: {
            candidateId: '880e8400-e29b-41d4-a716-446655440000',
            name: '서울숲공원',
            category: '공원',
            address: '서울 성동구 뚝섬로 273',
            subwayLine: '서울숲역',
            latitude: 37.5444,
            longitude: 127.0374,
            externalPlaceId: 'kakao-123',
          },
          placeProposalSkipped: false,
          placeProposalCompletedAt: '2026-12-07T06:05:00.000Z',
          progress: {
            expectedMembers: 4,
            completedMembers: 2,
          },
        },
      },
      completedPlaceSkipped: {
        summary: '희망 장소 제안을 건너뛰기로 저장한 상태',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          meetingStatus: 'COLLECTING',
          completed: true,
          startingPoint: {
            name: '강남역',
            address: '서울 강남구 강남대로 396',
            latitude: 37.4979,
            longitude: 127.0276,
            completedAt: '2026-12-07T06:05:00.000Z',
          },
          tastes: ['맛집', '카페', '야경'],
          tasteCompletedAt: '2026-12-07T06:05:00.000Z',
          proposedPlace: null,
          placeProposalSkipped: true,
          placeProposalCompletedAt: '2026-12-07T06:05:00.000Z',
          progress: {
            expectedMembers: 4,
            completedMembers: 2,
          },
        },
      },
    },
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(60),
    },
  })
  @ApiValidationErrorResponse({
    description: '잘못된 `roomId` UUID 형식 (`VALIDATION_ERROR`)',
    detailsExample: [
      { field: '_root', reason: '올바른 모임 공간 ID(UUID)가 아닙니다.' },
    ],
  })
  @ApiSessionUnauthorizedResponse()
  @ApiSpaceForbiddenResponse()
  @ApiErrorResponse({
    status: 404,
    description: '모임 정보를 찾을 수 없음 (`MEETING_NOT_FOUND`)',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '모임 정보를 찾을 수 없습니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 60 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async getMyInput(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<MyInputResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.spaceMyInputService.getMyInput(
      roomId,
      session.profile.id,
    );
    return this.toResponseDto(result);
  }

  @Put()
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-my-input-put', limit: 20, windowMs: 60_000 })
  @ApiCookieAuth('swyp_session')
  @ApiOperation({
    summary: '내 출발 위치·오늘의 취향·희망 장소 제안 저장/수정',
    description:
      '출발 위치, 오늘의 취향 1~3개(`FIXED_TASTES` 30종 중 중복 없이 선택, 서버가 배열 순서를 정렬하지 않고 그대로 저장·반환), 선택적 희망 장소(0~1개)를 단일 트랜잭션으로 저장하거나 덮어씁니다. 최신 모임이 `COLLECTING` 상태일 때만 수정할 수 있습니다.\n\n' +
      '- **장소 제안 포함 요청**: `proposedPlace` 객체를 전달하면 `placeProposalSkipped: false`로 저장됩니다. `externalPlaceId`가 있으면 동일 ID 후보를 우선 재사용하고, 없으면 이름·주소(공백 제거·소문자·NFKC 정규화)가 같은 기존 무ID(`externalPlaceId: null`) `USER` 후보를 재사용합니다(이 경우 기존 후보의 `externalPlaceId`는 `null`로 유지됩니다). `externalPlaceId`가 `null`/생략인 경우에도 정규화된 이름·주소가 같은 기존 `USER` 후보(무ID 우선)를 재사용합니다. 서로 다른 `externalPlaceId` 간에는 일괄 병합하지 않습니다.\n' +
      '- **자동 투표 시작**: 입력 커밋 후 완료자가 2명 이상이고 설정 인원 전원이 완료했거나 최초 공유 후 48시간이 지났으면 후보를 확인합니다. 후보가 있으면 버튼 클릭 없이 투표가 시작됩니다. 저장 응답의 `meetingStatus`가 `VOTING`이면 소켓 이벤트를 기다리지 않고 투표 화면으로 이동하세요. 후보가 없어 `COLLECTING` 상태가 유지되면 입력을 계속 수정할 수 있습니다.\n\n' +
      '- **장소 제안 건너뛰기 요청**: `proposedPlace`를 `null`로 보내거나 생략하면 `proposedPlace: null, placeProposalSkipped: true`로 저장되며, 기존에 제안했던 후보가 변경/제거되고 `USER` 소스이며 다른 참여자의 참조가 없으면 자동 삭제됩니다.\n\n' +
      '건너뛰기 요청 예시:\n' +
      '```json\n' +
      '{\n' +
      '  "startingPoint": { "name": "강남역", "address": "서울 강남구 강남대로 396", "latitude": 37.4979, "longitude": 127.0276 },\n' +
      '  "tastes": ["맛집", "카페", "야경"],\n' +
      '  "proposedPlace": null\n' +
      '}\n' +
      '```',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '내 입력 저장 완료 (장소 제안 포함 / 건너뛰기 2가지 상태)',
    type: MyInputResponseDto,
    examples: {
      savedWithPlace: {
        summary: '희망 장소 제안을 포함해 저장한 응답',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          meetingStatus: 'COLLECTING',
          completed: true,
          startingPoint: {
            name: '강남역',
            address: '서울 강남구 강남대로 396',
            latitude: 37.4979,
            longitude: 127.0276,
            completedAt: '2026-12-07T06:05:00.000Z',
          },
          tastes: ['맛집', '카페', '야경'],
          tasteCompletedAt: '2026-12-07T06:05:00.000Z',
          proposedPlace: {
            candidateId: '880e8400-e29b-41d4-a716-446655440000',
            name: '서울숲공원',
            category: '공원',
            address: '서울 성동구 뚝섬로 273',
            subwayLine: '서울숲역',
            latitude: 37.5444,
            longitude: 127.0374,
            externalPlaceId: 'kakao-123',
          },
          placeProposalSkipped: false,
          placeProposalCompletedAt: '2026-12-07T06:05:00.000Z',
          progress: {
            expectedMembers: 4,
            completedMembers: 1,
          },
        },
      },
      savedPlaceSkipped: {
        summary: '희망 장소 제안을 null/생략으로 건너뛰기 저장한 응답',
        value: {
          spaceId: '550e8400-e29b-41d4-a716-446655440000',
          meetingId: '660e8400-e29b-41d4-a716-446655440000',
          meetingStatus: 'COLLECTING',
          completed: true,
          startingPoint: {
            name: '강남역',
            address: '서울 강남구 강남대로 396',
            latitude: 37.4979,
            longitude: 127.0276,
            completedAt: '2026-12-07T06:05:00.000Z',
          },
          tastes: ['맛집', '카페', '야경'],
          tasteCompletedAt: '2026-12-07T06:05:00.000Z',
          proposedPlace: null,
          placeProposalSkipped: true,
          placeProposalCompletedAt: '2026-12-07T06:05:00.000Z',
          progress: {
            expectedMembers: 4,
            completedMembers: 1,
          },
        },
      },
    },
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(20),
    },
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      {
        field: 'tastes',
        reason: '오늘의 취향은 최소 1개를 선택해 주세요.',
      },
      {
        field: 'startingPoint.latitude',
        reason: '위도는 -90 이상 90 이하여야 합니다.',
      },
    ],
    includeMalformedJson: true,
  })
  @ApiSessionUnauthorizedResponse()
  @ApiSpaceForbiddenResponse()
  @ApiErrorResponse({
    status: 404,
    description: '모임 정보를 찾을 수 없음 (`MEETING_NOT_FOUND`)',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '모임 정보를 찾을 수 없습니다.',
    },
  })
  @ApiErrorResponse({
    status: 409,
    description:
      '투표가 시작되었거나 종료된 모임(`COLLECTING` 이외 상태)에서는 입력을 수정할 수 없음 (`MEETING_INPUT_CLOSED`)',
    example: {
      code: 'MEETING_INPUT_CLOSED',
      message:
        '투표가 시작되었거나 종료된 모임에서는 입력을 수정할 수 없습니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 20 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async upsertMyInput(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Body({
      schema: upsertMyInputRequestSchema,
      pipes: [new ZodValidationPipe(upsertMyInputRequestSchema)],
    })
    body: UpsertMyInputRequestBody,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<MyInputResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.spaceMyInputService.upsertMyInput({
      spaceId: roomId,
      profileId: session.profile.id,
      startingPoint: {
        name: body.startingPoint.name,
        address: body.startingPoint.address,
        latitude: body.startingPoint.latitude,
        longitude: body.startingPoint.longitude,
      },
      tastes: [...body.tastes],
      proposedPlace: body.proposedPlace
        ? {
            name: body.proposedPlace.name,
            address: body.proposedPlace.address,
            category: body.proposedPlace.category ?? null,
            subwayLine: body.proposedPlace.subwayLine ?? null,
            latitude: body.proposedPlace.latitude,
            longitude: body.proposedPlace.longitude,
            externalPlaceId: body.proposedPlace.externalPlaceId ?? null,
          }
        : null,
    });
    return this.toResponseDto(result);
  }

  private toResponseDto(result: MyInputResult): MyInputResponseDto {
    return {
      spaceId: result.spaceId,
      meetingId: result.meetingId,
      meetingStatus: result.meetingStatus,
      completed: result.completed,
      startingPoint: result.startingPoint
        ? {
            name: result.startingPoint.name,
            address: result.startingPoint.address,
            latitude: result.startingPoint.latitude,
            longitude: result.startingPoint.longitude,
            completedAt: result.startingPoint.completedAt.toISOString(),
          }
        : null,
      tastes: [...result.tastes],
      tasteCompletedAt: result.tasteCompletedAt
        ? result.tasteCompletedAt.toISOString()
        : null,
      proposedPlace: result.proposedPlace
        ? {
            candidateId: result.proposedPlace.candidateId,
            name: result.proposedPlace.name,
            category: result.proposedPlace.category,
            address: result.proposedPlace.address,
            subwayLine: result.proposedPlace.subwayLine,
            latitude: result.proposedPlace.latitude,
            longitude: result.proposedPlace.longitude,
            externalPlaceId: result.proposedPlace.externalPlaceId,
          }
        : null,
      placeProposalSkipped: result.placeProposalSkipped,
      placeProposalCompletedAt: result.placeProposalCompletedAt
        ? result.placeProposalCompletedAt.toISOString()
        : null,
      progress: {
        expectedMembers: result.progress.expectedMembers,
        completedMembers: result.progress.completedMembers,
      },
    };
  }
}
