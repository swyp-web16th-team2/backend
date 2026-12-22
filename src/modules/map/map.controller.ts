import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiExtraModels,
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
import { assertSpaceMembership } from '../space/assert-space-membership.js';
import { roomIdParamSchema } from '../space/dto/create-space.request.dto.js';
import {
  MapCenterDto,
  MapCongestionDto,
  MapResponseDto,
  MapRoadControlDto,
} from './dto/map.response.dto.js';
import type { MapResult } from './map.entity.js';
import { MapService } from './map.service.js';

const SPACE_ID = '550e8400-e29b-41d4-a716-446655440000';
const MEETING_ID = '660e8400-e29b-41d4-a716-446655440000';

@ApiTags('Space')
@ApiExtraModels(MapCenterDto, MapCongestionDto, MapRoadControlDto)
@Controller('spaces/:roomId/map')
export class MapController {
  constructor(private readonly mapService: MapService) {}

  @Get()
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'space-map-get', limit: 30, windowMs: 60_000 })
  @ApiCookieAuth('moit_session')
  @ApiOperation({
    summary: '지도 탭 혼잡도·도로통제 조회',
    description:
      '현재 회차의 확정 장소 기준으로 서울시 실시간 혼잡도(가장 가까운 혼잡도 장소, 2km 이내)와 반경 1km 안의 진행 중인 도로통제(TOPIS)를 반환합니다(`FEAT-024`). 확정 전이거나 종료 후 공백기에는 `available: false`와 모임 상태·모임장 여부만 반환해 프론트가 리더/구성원 안내 화면을 나눌 수 있습니다. 확정 장소가 서울 밖이면 `supported: false`입니다. 혼잡도는 조회 시 서울시에서 가져와 10분간 재사용하고, 도로통제는 서버가 10분마다 수집해 둔 값을 씁니다. 한쪽 데이터를 가져오지 못해도 200으로 응답하고 그 값만 `null`로 내려갑니다.',
  })
  @ApiParam({
    name: 'roomId',
    format: 'uuid',
    example: SPACE_ID,
    description: '모임 공간 ID (UUID)',
  })
  @ApiOkResponse({
    description: '지도 정보',
    type: MapResponseDto,
    examples: {
      confirmed: {
        summary: '확정 후 (혼잡도·도로통제 있음)',
        value: {
          spaceId: SPACE_ID,
          meetingId: MEETING_ID,
          status: 'CONFIRMED',
          isHost: false,
          available: true,
          supported: true,
          center: {
            name: '서울숲',
            address: '서울 성동구 뚝섬로 273',
            latitude: 37.5444,
            longitude: 127.0374,
          },
          congestion: {
            areaCode: 'POI101',
            areaName: '서울숲공원',
            distanceM: 15,
            level: 'NORMAL',
            message: '사람이 몰려있을 수 있지만 크게 붐비지는 않아요.',
            populationMin: 8000,
            populationMax: 10000,
            measuredAt: '2027-01-02T00:50:00.000Z',
            isStale: false,
          },
          roadControl: {
            radiusM: 1000,
            hasControl: true,
            count: 1,
            checkedAt: '2027-01-02T00:52:10.000Z',
            isStale: false,
            items: [
              {
                id: '981200',
                type: 'CONSTRUCTION',
                description:
                  '뚝섬로 도로보수공사\n-일시 : 27.1.2(토) 08:00~18:00\n-장소 : 뚝섬로 성수사거리\n-통제 : 1개 차로 부분통제',
                roadName: '뚝섬로',
                startNodeName: '성수사거리',
                endNodeName: '서울숲입구',
                title: '뚝섬로 도로보수공사',
                place: '뚝섬로 성수사거리',
                control: '1개 차로 부분통제',
                latitude: 37.5471,
                longitude: 127.0418,
                distanceM: 480,
                startedAt: '2027-01-01T23:00:00.000Z',
                expectedClearAt: '2027-01-02T09:00:00.000Z',
              },
            ],
          },
        },
      },
      dataUnavailable: {
        summary: '확정 후 (혼잡도·도로통제 정보 없음)',
        value: {
          spaceId: SPACE_ID,
          meetingId: MEETING_ID,
          status: 'CONFIRMED',
          isHost: true,
          available: true,
          supported: true,
          center: {
            name: '서울숲',
            address: '서울 성동구 뚝섬로 273',
            latitude: 37.5444,
            longitude: 127.0374,
          },
          congestion: null,
          roadControl: null,
        },
      },
      notConfirmed: {
        summary: '확정 전 또는 종료 후 공백기',
        value: {
          spaceId: SPACE_ID,
          meetingId: MEETING_ID,
          status: 'VOTING',
          isHost: true,
          available: false,
          supported: false,
          center: null,
          congestion: null,
          roadControl: null,
        },
      },
    },
    headers: {
      ...SESSION_SET_COOKIE_HEADER,
      ...rateLimitSuccessHeaders(30),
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
    description: '모임 공간에 회차가 없음 (`MEETING_NOT_FOUND`)',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '모임 정보를 찾을 수 없습니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 30 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async getMap(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<MapResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.mapService.getMap(roomId, session.profile.isHost);
    return this.toResponseDto(result);
  }

  private toResponseDto(result: MapResult): MapResponseDto {
    return {
      spaceId: result.spaceId,
      meetingId: result.meetingId,
      status: result.status,
      isHost: result.isHost,
      available: result.available,
      supported: result.supported,
      center: result.center
        ? {
            name: result.center.name,
            address: result.center.address,
            latitude: result.center.latitude,
            longitude: result.center.longitude,
          }
        : null,
      congestion: result.congestion
        ? {
            areaCode: result.congestion.areaCode,
            areaName: result.congestion.areaName,
            distanceM: result.congestion.distanceM,
            level: result.congestion.level,
            message: result.congestion.message,
            populationMin: result.congestion.populationMin,
            populationMax: result.congestion.populationMax,
            measuredAt: result.congestion.measuredAt.toISOString(),
            isStale: result.congestion.isStale,
          }
        : null,
      roadControl: result.roadControl
        ? {
            radiusM: result.roadControl.radiusM,
            hasControl: result.roadControl.hasControl,
            count: result.roadControl.count,
            checkedAt: result.roadControl.checkedAt.toISOString(),
            isStale: result.roadControl.isStale,
            items: result.roadControl.items.map((item) => ({
              id: item.accId,
              type: item.type,
              description: item.description,
              roadName: item.roadName,
              startNodeName: item.startNodeName,
              endNodeName: item.endNodeName,
              title: item.title,
              place: item.place,
              control: item.control,
              latitude: item.latitude,
              longitude: item.longitude,
              distanceM: item.distanceM,
              startedAt: item.startedAt.toISOString(),
              expectedClearAt: item.expectedClearAt
                ? item.expectedClearAt.toISOString()
                : null,
            })),
          }
        : null,
    };
  }
}
