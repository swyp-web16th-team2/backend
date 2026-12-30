import {
  Body,
  Controller,
  Put,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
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
import { roomIdParamSchema } from './dto/space-validation.js';
import {
  SpaceCandidatesResponseDto,
  VotingBallotResponseDto,
  VotingCloseResponseDto,
  VotingConfirmationResponseDto,
  SpaceVotingStartResponseDto,
} from './dto/space-voting.response.dto.js';
import { SpaceVotingService } from './space-voting.service.js';

const ballotSchema = z.strictObject({
  candidateIds: z
    .array(z.uuid().transform((id) => id.toLowerCase()))
    .min(1)
    .max(3),
});
const confirmationSchema = z.strictObject({
  candidateId: z.uuid().transform((id) => id.toLowerCase()),
});
const meetingIdSchema = z.uuid('올바른 모임 회차 ID(UUID)가 아닙니다.');

@ApiTags('Space')
@ApiCookieAuth('moit_session')
@ApiParam({ name: 'roomId', format: 'uuid', description: '모임 공간 ID' })
@Controller('spaces/:roomId')
@UseGuards(SessionAuthGuard, RateLimitGuard)
export class SpaceVotingController {
  constructor(private readonly votingService: SpaceVotingService) {}

  @Get('candidates')
  @RateLimit({
    keyPrefix: 'space-candidates-read',
    limit: 60,
    windowMs: 60_000,
  })
  @ApiOperation({
    summary: '최신 모임 장소 후보 조회',
    description:
      '같은 공간의 모임원이 최신 회차의 직접 제안(USER)과 저장된 AI 추천(AI) 후보를 조회합니다. 입력 수집 중에는 현재 후보, 투표 시작 후에는 시작 시 고정한 후보를 반환합니다. 직접 제안 후보에는 현재 해당 후보를 제안한 모임원의 닉네임 목록과 인원수가 포함됩니다. 시작 후 입장한 모임원도 조회할 수 있습니다. 투표 중에는 후보별 투표 인원과 유력후보 여부를 제공하며, 소켓 meeting:collecting:updated의 ballot_updated 또는 voting_closed 수신 시 이 API를 재조회합니다. 빈 목록이면 투표할 후보가 없어 직접 제안이 필요합니다.',
  })
  @ApiOkResponse({
    type: SpaceCandidatesResponseDto,
    headers: { ...SESSION_SET_COOKIE_HEADER, ...rateLimitSuccessHeaders(60) },
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      { field: '_root', reason: '올바른 모임 공간 ID(UUID)가 아닙니다.' },
    ],
  })
  @ApiSessionUnauthorizedResponse()
  @ApiSpaceForbiddenResponse()
  @ApiErrorResponse({
    status: 404,
    description: '모임 회차 없음',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '모임 정보를 찾을 수 없습니다.',
    },
  })
  @ApiRateLimitErrorResponse({ limit: 60 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async getCandidates(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<SpaceCandidatesResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.votingService.getCandidates(
      roomId,
      session.profile.id,
    );
    return {
      spaceId: result.spaceId,
      meetingId: result.meetingId,
      meetingStatus: result.meetingStatus,
      votingStartedAt: result.votingStartedAt?.toISOString() ?? null,
      votingEndsAt: result.votingEndsAt?.toISOString() ?? null,
      votingEndedAt: result.votingEndedAt?.toISOString() ?? null,
      confirmedCandidateId: result.confirmedCandidateId,
      myCandidateIds: result.myCandidateIds,
      submittedBallotCount: result.submittedBallotCount,
      allMembersVoted: result.allMembersVoted,
      canCloseVoting: result.canCloseVoting,
      result: result.result,
      votingSelectionLimit: result.votingSelectionLimit,
      recommendationStatus: result.recommendationStatus,
      candidates: result.candidates.map((candidate) => ({
        id: candidate.id,
        sourceType: candidate.sourceType,
        proposerNicknames: candidate.proposerNicknames,
        proposerCount: candidate.proposerCount,
        voteCount: candidate.voteCount,
        isLeading: candidate.isLeading,
        aiCategory: candidate.aiCategory,
        aiReason: candidate.aiReason,
        aiBasis: candidate.aiBasis,
        name: candidate.name,
        category: candidate.category,
        categoryGroup: candidate.categoryGroup,
        address: candidate.address,
        displayAddress: candidate.displayAddress,
        subwayLine: candidate.subwayLine,
        subwayLines: candidate.subwayLines,
        latitude: candidate.latitude,
        longitude: candidate.longitude,
        externalPlaceId: candidate.externalPlaceId,
      })),
    };
  }

  @Post('meetings/:meetingId/voting/start')
  @HttpCode(200)
  @RateLimit({ keyPrefix: 'space-voting-start', limit: 30, windowMs: 60_000 })
  @ApiParam({
    name: 'meetingId',
    format: 'uuid',
    description: '시작할 최신 모임 회차 ID',
  })
  @ApiOperation({
    summary: '모임장이 투표 시작',
    description:
      '최신 회차의 입력 완료자가 2명 이상이고 후보가 1개 이상이면 시작합니다. 요청 본문은 없습니다. 진행 중인 투표에 재요청하면 최초 시작 시각을 반환합니다. 서버는 설정 인원 전원 입력 완료 시 자동 시작하며, 최초 공유 48시간 이후에는 완료자 2명 이상일 때 시작합니다. 48시간 시점에 완료자가 부족하면 다음 입력 완료 시 재평가합니다. 후보가 0개면 입력 수집을 유지하며, 후보 추가 시 재평가합니다. 시간 경과는 서버가 30초 주기로 확인합니다. 추천이 진행 중이면 최대 5초 기다린 뒤 확보한 후보를 고정합니다.',
  })
  @ApiOkResponse({
    type: SpaceVotingStartResponseDto,
    headers: { ...SESSION_SET_COOKIE_HEADER, ...rateLimitSuccessHeaders(30) },
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      { field: '_root', reason: '올바른 모임 회차 ID(UUID)가 아닙니다.' },
    ],
  })
  @ApiSessionUnauthorizedResponse()
  @ApiErrorResponse({
    status: 403,
    description: '다른 공간의 세션 또는 모임장이 아닌 모임원',
    examples: {
      spaceAccessDenied: {
        summary: '다른 모임 공간의 세션',
        value: {
          code: 'SPACE_ACCESS_DENIED',
          message: '해당 모임 공간에 속한 프로필이 아닙니다.',
        },
      },
      hostOnly: {
        summary: '모임장 권한 필요',
        value: {
          code: 'HOST_ONLY_ACTION',
          message: '모임장만 투표를 시작할 수 있습니다.',
        },
      },
    },
  })
  @ApiErrorResponse({
    status: 404,
    description: '현재 회차 없음 또는 회차 불일치',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '현재 모임 회차를 찾을 수 없습니다.',
    },
  })
  @ApiErrorResponse({
    status: 409,
    description: '현재 회차의 시작 조건을 충족하지 않음',
    examples: {
      insufficientInputs: {
        summary: '완료자 2명 미만',
        value: {
          code: 'VOTING_NOT_ENOUGH_COMPLETED_INPUTS',
          message: '입력을 완료한 사람이 2명 이상이어야 합니다.',
        },
      },
      inputChanged: {
        summary: '추천 준비 중 입력 변경',
        value: {
          code: 'VOTING_INPUT_CHANGED',
          message:
            '모임원 입력이 바뀌었습니다. 투표 시작을 다시 요청해 주세요.',
        },
      },
      noCandidates: {
        summary: '후보 0개',
        value: {
          code: 'VOTING_NO_CANDIDATES',
          message: '투표할 후보가 없습니다. 장소를 직접 제안해 주세요.',
        },
      },
      votingStartClosed: {
        summary: '이미 투표 마감 또는 종료',
        value: {
          code: 'MEETING_VOTING_START_CLOSED',
          message: '현재 상태에서는 투표를 시작할 수 없습니다.',
        },
      },
    },
  })
  @ApiRateLimitErrorResponse({ limit: 30 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async startVoting(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Param('meetingId', new ZodValidationPipe(meetingIdSchema))
    meetingId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<SpaceVotingStartResponseDto> {
    assertSpaceMembership(session, roomId);
    const result = await this.votingService.startManually(
      roomId,
      meetingId,
      session.profile.id,
    );
    return {
      spaceId: result.spaceId,
      meetingId: result.meetingId,
      meetingStatus: result.meetingStatus,
      votingStartedAt: result.votingStartedAt?.toISOString() ?? null,
      votingEndsAt: result.votingEndsAt?.toISOString() ?? null,
    };
  }
  @Put('meetings/:meetingId/voting/ballot')
  @RateLimit({ keyPrefix: 'space-voting-ballot', limit: 30, windowMs: 60_000 })
  @ApiOperation({
    summary: '최신 모임 후보 투표 제출·변경',
    description:
      '처음 제출하거나 기존 선택 전체를 교체합니다. 해당 모임 공간에 속한 모임원이 마감 시각 전까지 시작 시 고정된 후보 및 선택 한도 내에서 제출할 수 있습니다(취향 입력 미완료 멤버·투표 시작 후 합류 멤버 포함). 중복·다른 회차 후보·한도 초과는 400, 공간 소속이 아니거나 프로필이 없으면 403, 마감 후 또는 후보가 없으면 409입니다.',
  })
  @ApiParam({ name: 'meetingId', format: 'uuid' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['candidateIds'],
      additionalProperties: false,
      properties: {
        candidateIds: {
          type: 'array',
          items: { type: 'string', format: 'uuid' },
          minItems: 1,
          maxItems: 3,
          uniqueItems: true,
        },
      },
    },
  })
  @ApiOkResponse({
    type: VotingBallotResponseDto,
    headers: { ...SESSION_SET_COOKIE_HEADER, ...rateLimitSuccessHeaders(30) },
  })
  @ApiErrorResponse({
    status: 400,
    description: '요청 형식 또는 후보 선택 검증 실패',
    examples: {
      validationError: {
        summary: '요청 값 검증 실패',
        value: {
          code: 'VALIDATION_ERROR',
          message: '입력값이 올바르지 않습니다.',
          details: [
            {
              field: 'candidateIds',
              reason: '올바른 후보 ID 목록이 필요합니다.',
            },
          ],
        },
      },
      malformedJson: {
        summary: '잘못된 JSON 본문',
        value: { code: 'BAD_REQUEST', message: '잘못된 JSON 본문입니다.' },
      },
      invalidSelection: {
        summary: '허용 범위를 벗어난 후보 선택',
        value: {
          code: 'INVALID_VOTING_SELECTION',
          message:
            '현재 회차의 후보를 선택 한도 내에서 중복 없이 선택해 주세요.',
        },
      },
    },
  })
  @ApiSessionUnauthorizedResponse()
  @ApiErrorResponse({
    status: 403,
    description: '다른 모임 공간의 세션 또는 투표 대상이 아닌 모임원',
    examples: {
      spaceAccessDenied: {
        summary: '다른 모임 공간의 세션',
        value: {
          code: 'SPACE_ACCESS_DENIED',
          message: '해당 모임 공간에 속한 프로필이 아닙니다.',
        },
      },
      ineligibleMember: {
        summary: '투표 대상이 아닌 모임원',
        value: {
          code: 'VOTING_INELIGIBLE_MEMBER',
          message: '이 회차의 투표 대상이 아닙니다.',
        },
      },
    },
  })
  @ApiErrorResponse({
    status: 404,
    description: '현재 회차 없음',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '현재 모임 회차를 찾을 수 없습니다.',
    },
  })
  @ApiErrorResponse({
    status: 409,
    description: '현재 회차에 투표할 수 없음',
    examples: {
      votingNotOpen: {
        summary: '투표 진행 상태가 아니거나 기한 경과',
        value: {
          code: 'VOTING_NOT_OPEN',
          message: '투표를 제출할 수 있는 상태가 아닙니다.',
        },
      },
      noCandidates: {
        summary: '투표할 후보 없음',
        value: {
          code: 'VOTING_NO_CANDIDATES',
          message: '투표할 후보가 없습니다.',
        },
      },
    },
  })
  @ApiRateLimitErrorResponse({ limit: 30 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async submitBallot(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Param('meetingId', new ZodValidationPipe(meetingIdSchema))
    meetingId: string,
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(ballotSchema))
    body: z.infer<typeof ballotSchema>,
  ): Promise<VotingBallotResponseDto> {
    assertSpaceMembership(session, roomId);
    const ballot = await this.votingService.submitBallot(
      roomId,
      meetingId,
      session.profile.id,
      body.candidateIds,
    );
    return { ...ballot, submittedAt: ballot.submittedAt.toISOString() };
  }

  @Post('meetings/:meetingId/voting/close')
  @HttpCode(200)
  @RateLimit({ keyPrefix: 'space-voting-close', limit: 30, windowMs: 60_000 })
  @ApiOperation({
    summary: '최신 모임 투표 마감 및 집계',
    description:
      '모임장이 2명 이상의 모임원이 투표를 제출한 회차를 수동 마감합니다. 마감 시각이 경과한 경우 제출자 수와 관계없이 집계합니다. 재호출하면 기존 집계와 마감 시각을 반환합니다.',
  })
  @ApiParam({ name: 'meetingId', format: 'uuid' })
  @ApiOkResponse({
    type: VotingCloseResponseDto,
    headers: { ...SESSION_SET_COOKIE_HEADER, ...rateLimitSuccessHeaders(30) },
  })
  @ApiValidationErrorResponse({
    detailsExample: [
      { field: '_root', reason: '요청 값이 올바르지 않습니다.' },
    ],
  })
  @ApiSessionUnauthorizedResponse()
  @ApiErrorResponse({
    status: 403,
    description: '다른 모임 공간의 세션 또는 모임장이 아닌 모임원',
    examples: {
      spaceAccessDenied: {
        summary: '다른 모임 공간의 세션',
        value: {
          code: 'SPACE_ACCESS_DENIED',
          message: '해당 모임 공간에 속한 프로필이 아닙니다.',
        },
      },
      hostOnly: {
        summary: '모임장 권한 필요',
        value: {
          code: 'HOST_ONLY_ACTION',
          message: '모임장만 수행할 수 있습니다.',
        },
      },
    },
  })
  @ApiErrorResponse({
    status: 404,
    description: '현재 회차 없음',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '현재 모임 회차를 찾을 수 없습니다.',
    },
  })
  @ApiErrorResponse({
    status: 409,
    description: '마감 불가',
    examples: {
      votingNotOpen: {
        summary: '마감할 수 있는 투표 없음',
        value: {
          code: 'VOTING_NOT_OPEN',
          message: '마감할 수 있는 투표가 없습니다.',
        },
      },
      notEnoughBallots: {
        summary: '투표 제출자 2명 미만',
        value: {
          code: 'VOTING_NOT_ENOUGH_BALLOTS',
          message: '투표를 제출한 모임원이 2명 이상이어야 합니다.',
        },
      },
    },
  })
  @ApiRateLimitErrorResponse({ limit: 30 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async closeVoting(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Param('meetingId', new ZodValidationPipe(meetingIdSchema))
    meetingId: string,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<VotingCloseResponseDto> {
    assertSpaceMembership(session, roomId);
    const { meetingStatus, votingEndedAt, result } =
      await this.votingService.closeManually(
        roomId,
        meetingId,
        session.profile.id,
      );
    return {
      meetingId,
      meetingStatus,
      votingEndedAt: votingEndedAt.toISOString(),
      result,
    };
  }

  @Post('meetings/:meetingId/voting/confirm')
  @HttpCode(200)
  @RateLimit({ keyPrefix: 'space-voting-confirm', limit: 30, windowMs: 60_000 })
  @ApiOperation({
    summary: '최신 모임 최종 장소 확정',
    description:
      '모임장만 마감된 투표의 1위 후보를 확정할 수 있습니다. 동률이면 공동 1위 중 하나를 선택합니다. 확정 후 재호출하면 첫 확정 결과를 반환합니다.',
  })
  @ApiParam({ name: 'meetingId', format: 'uuid' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['candidateId'],
      additionalProperties: false,
      properties: {
        candidateId: { type: 'string', format: 'uuid' },
      },
    },
  })
  @ApiOkResponse({
    type: VotingConfirmationResponseDto,
    headers: { ...SESSION_SET_COOKIE_HEADER, ...rateLimitSuccessHeaders(30) },
  })
  @ApiErrorResponse({
    status: 400,
    description: '요청 형식 오류 또는 1위가 아닌 후보 선택',
    examples: {
      validationError: {
        summary: '요청 값 검증 실패',
        value: {
          code: 'VALIDATION_ERROR',
          message: '입력값이 올바르지 않습니다.',
          details: [
            { field: 'candidateId', reason: '올바른 후보 ID가 필요합니다.' },
          ],
        },
      },
      malformedJson: {
        summary: '잘못된 JSON 본문',
        value: { code: 'BAD_REQUEST', message: '잘못된 JSON 본문입니다.' },
      },
      notWinner: {
        summary: '1위가 아닌 후보 선택',
        value: {
          code: 'VOTING_CANDIDATE_NOT_WINNER',
          message: '1위 후보만 확정할 수 있습니다.',
        },
      },
    },
  })
  @ApiSessionUnauthorizedResponse()
  @ApiErrorResponse({
    status: 403,
    description: '다른 모임 공간의 세션 또는 모임장이 아닌 모임원',
    examples: {
      spaceAccessDenied: {
        summary: '다른 모임 공간의 세션',
        value: {
          code: 'SPACE_ACCESS_DENIED',
          message: '해당 모임 공간에 속한 프로필이 아닙니다.',
        },
      },
      hostOnly: {
        summary: '모임장 권한 필요',
        value: {
          code: 'HOST_ONLY_ACTION',
          message: '모임장만 수행할 수 있습니다.',
        },
      },
    },
  })
  @ApiErrorResponse({
    status: 404,
    description: '현재 회차 없음',
    example: {
      code: 'MEETING_NOT_FOUND',
      message: '현재 모임 회차를 찾을 수 없습니다.',
    },
  })
  @ApiErrorResponse({
    status: 409,
    description: '투표 마감 전 또는 유효표 없음',
    examples: {
      votingNotClosed: {
        summary: '투표가 아직 마감되지 않음',
        value: {
          code: 'VOTING_NOT_CLOSED',
          message: '투표가 마감된 뒤 장소를 확정할 수 있습니다.',
        },
      },
      noWinner: {
        summary: '확정할 1위 후보 없음',
        value: {
          code: 'VOTING_NO_WINNER',
          message: '유효한 투표가 없어 확정할 1위 후보가 없습니다.',
        },
      },
    },
  })
  @ApiRateLimitErrorResponse({ limit: 30 })
  @ApiInternalServerErrorDocResponse()
  @ApiCookieConfigServiceUnavailableResponse()
  async confirmPlace(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Param('meetingId', new ZodValidationPipe(meetingIdSchema))
    meetingId: string,
    @CurrentSession() session: AuthenticatedSession,
    @Body(new ZodValidationPipe(confirmationSchema))
    body: z.infer<typeof confirmationSchema>,
  ): Promise<VotingConfirmationResponseDto> {
    assertSpaceMembership(session, roomId);
    const { meetingStatus, candidateId, confirmedAt } =
      await this.votingService.confirmPlace(
        roomId,
        meetingId,
        session.profile.id,
        body.candidateId,
      );
    return {
      meetingId,
      meetingStatus,
      candidateId,
      confirmedAt: confirmedAt.toISOString(),
    };
  }
}
