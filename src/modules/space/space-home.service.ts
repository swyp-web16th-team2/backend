import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';
import {
  canEndMeeting,
  computeDDay,
  type EndMeetingCommand,
  isMeetingDayPassed,
  type MeetingEndResult,
  type MeetingEndTarget,
  type SpaceHomeResult,
} from './space-home.entity.js';
import { SpaceHomeRepository } from './space-home.repository.js';

function meetingNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'MEETING_NOT_FOUND',
    '모임 정보를 찾을 수 없습니다.',
  );
}

function toEndResult(meeting: MeetingEndTarget): MeetingEndResult {
  return {
    meetingId: meeting.id,
    status: meeting.status,
    endedAt: meeting.endedAt,
  };
}

@Injectable()
export class SpaceHomeService {
  constructor(private readonly spaceHomeRepository: SpaceHomeRepository) {}

  async getHome(
    spaceId: string,
    isHost: boolean,
    now: Date = new Date(),
  ): Promise<SpaceHomeResult> {
    const snapshot = await this.spaceHomeRepository.findHomeSnapshot(spaceId);
    if (!snapshot) {
      throw meetingNotFound();
    }

    const { meeting } = snapshot;
    return {
      spaceId: snapshot.spaceId,
      spaceName: snapshot.spaceName,
      memberCount: snapshot.memberCount,
      meetingId: meeting.id,
      meetingName: meeting.name,
      status: meeting.status,
      scheduledAt: meeting.scheduledAt,
      dDay: computeDDay(meeting.scheduledAt, now),
      isHost,
      // 확정 전(COLLECTING·VOTING·VOTE_CLOSED)에는 장소를 내려주지 않는다.
      confirmedPlace:
        meeting.status === 'CONFIRMED' || meeting.status === 'ENDED'
          ? meeting.confirmedPlace
          : null,
      canEnd: canEndMeeting(meeting, isHost, now),
      endedAt: meeting.endedAt,
    };
  }

  async endMeeting(
    command: EndMeetingCommand,
    now: Date = new Date(),
  ): Promise<MeetingEndResult> {
    if (!command.isHost) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'HOST_ONLY_ACTION',
        '모임장만 모임을 종료할 수 있습니다.',
      );
    }

    const meeting = await this.spaceHomeRepository.findMeetingInSpace(
      command.spaceId,
      command.meetingId,
    );
    if (!meeting) {
      throw meetingNotFound();
    }

    // 이미 종료된 모임은 중복 요청으로 보고 에러 없이 현재 상태를 돌려준다.
    if (meeting.status === 'ENDED') {
      return toEndResult(meeting);
    }

    if (meeting.status !== 'CONFIRMED') {
      throw new AppException(
        HttpStatus.CONFLICT,
        'MEETING_NOT_CONFIRMED',
        '장소가 확정된 모임만 종료할 수 있습니다.',
      );
    }

    if (!isMeetingDayPassed(meeting.scheduledAt, now)) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'MEETING_NOT_FINISHED',
        '모임 날짜가 지난 뒤(다음 날 0시부터) 종료할 수 있습니다.',
      );
    }

    const updated = await this.spaceHomeRepository.markMeetingEnded(
      command.spaceId,
      command.meetingId,
      now,
    );

    // 다른 요청이 먼저 종료했으면 업데이트가 0건이다. 다시 읽어서 그 결과를 돌려준다.
    if (!updated) {
      const latest = await this.spaceHomeRepository.findMeetingInSpace(
        command.spaceId,
        command.meetingId,
      );
      if (latest?.status === 'ENDED') {
        return toEndResult(latest);
      }
      throw new AppException(
        HttpStatus.CONFLICT,
        'MEETING_NOT_CONFIRMED',
        '장소가 확정된 모임만 종료할 수 있습니다.',
      );
    }

    return { meetingId: meeting.id, status: 'ENDED', endedAt: now };
  }
}
