import { ApiProperty, getSchemaPath } from '@nestjs/swagger';
import {
  MEETING_STATUS_SWAGGER_DESCRIPTION,
  MEETING_STATUS_VALUES,
  type MeetingStatusValue,
} from '../../auth/auth.entity.js';
import {
  CONGESTION_LEVELS,
  type CongestionLevel,
} from '../congestion/congestion.entity.js';
import {
  ROAD_INCIDENT_TYPES,
  type RoadIncidentType,
} from '../road-incident/road-incident.entity.js';

const nullableRef = (dto: new () => unknown) => ({
  nullable: true,
  anyOf: [
    { $ref: getSchemaPath(dto) },
    { type: 'object' as const, nullable: true, enum: [null] },
  ],
});

export class MapCenterDto {
  @ApiProperty({ example: '서울숲' })
  name!: string;

  @ApiProperty({ example: '서울 성동구 뚝섬로 273' })
  address!: string;

  @ApiProperty({ example: 37.5444 })
  latitude!: number;

  @ApiProperty({ example: 127.0374 })
  longitude!: number;
}

export class MapCongestionDto {
  @ApiProperty({ example: 'POI101', description: '서울시 혼잡도 장소 코드' })
  areaCode!: string;

  @ApiProperty({ example: '서울숲공원', description: '혼잡도 기준 장소 이름' })
  areaName!: string;

  @ApiProperty({
    type: 'integer',
    example: 120,
    description: '확정 장소에서 혼잡도 기준 장소까지 직선거리(m, 최대 2,000)',
  })
  distanceM!: number;

  @ApiProperty({
    enum: [...CONGESTION_LEVELS],
    example: 'NORMAL',
    description:
      '혼잡도 4단계 (RELAXED: 여유, NORMAL: 보통, SLIGHTLY_CROWDED: 약간 붐빔, CROWDED: 붐빔)',
  })
  level!: CongestionLevel;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '사람이 몰려있을 수 있지만 크게 붐비지는 않아요.',
    description: '서울시 혼잡도 안내 문구',
  })
  message!: string | null;

  @ApiProperty({ type: 'integer', nullable: true, example: 44000 })
  populationMin!: number | null;

  @ApiProperty({ type: 'integer', nullable: true, example: 46000 })
  populationMax!: number | null;

  @ApiProperty({
    format: 'date-time',
    description: '서울시가 측정한 시각 (5분 단위로 갱신)',
  })
  measuredAt!: string;

  @ApiProperty({
    description:
      '서울시 호출이 실패해 1시간 안의 이전 기록을 대신 보여주는 중이면 true. 이때 `measuredAt` 기준 시각을 함께 표시하세요 (예: "13:05 기준")',
  })
  isStale!: boolean;
}

export class MapRoadIncidentDto {
  @ApiProperty({ example: '981200', description: 'TOPIS 돌발 ID' })
  id!: string;

  @ApiProperty({
    enum: [...ROAD_INCIDENT_TYPES],
    example: 'CONSTRUCTION',
    description:
      '통제 유형 (ACCIDENT: 사고·고장, CONSTRUCTION: 공사, RALLY_EVENT: 집회·행사, ETC: 기타)',
  })
  type!: RoadIncidentType;

  @ApiProperty({
    example:
      '탄천나들목 및 봉은교 구조개선공사\n-일시 : 26.4.7(화)10:00~27.2.28(일) 23:59\n-장소 : 봉은교\n-통제 : 양방향 전면통제',
    description:
      'TOPIS 통제 안내 원문. 줄바꿈(`\\n`)이 들어 있을 수 있으니 그대로 보여줄 때는 `white-space: pre-line` 등으로 표시하세요.',
  })
  description!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '탄천동로',
    description:
      '통제 구간의 도로명 (서울시 링크 정보 기준). link_id가 없거나 아직 찾지 못했으면 null',
  })
  roadName!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '종합운동장삼거리',
    description: '통제 구간 시작 지점 이름. 없으면 null',
  })
  startNodeName!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '청담IC',
    description:
      '통제 구간 끝 지점 이름. 없으면 null (예: `${startNodeName} > ${endNodeName}`로 구간 표시)',
  })
  endNodeName!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '탄천나들목 및 봉은교 구조개선공사',
    description:
      '안내문 첫 줄(제목). 사고·고장처럼 한 줄만 오는 경우 그 문장 전체',
  })
  title!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '봉은교',
    description:
      '안내문의 "장소 :" 줄. 형식이 없는 건(짧은 사고·고장 등)은 null. 도로명은 `roadName`을 쓰세요',
  })
  place!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '양방향 전면통제',
    description: '안내문의 "통제 :" 줄. 없으면 null',
  })
  control!: string | null;

  @ApiProperty({ example: 37.4979 })
  latitude!: number;

  @ApiProperty({ example: 127.0276 })
  longitude!: number;

  @ApiProperty({
    type: 'integer',
    example: 340,
    description: '확정 장소에서 통제 지점까지 직선거리(m)',
  })
  distanceM!: number;

  @ApiProperty({ format: 'date-time', description: '발생 시각' })
  startedAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: '해제 예정 시각 (TOPIS에 없으면 null)',
  })
  expectedClearAt!: string | null;
}

export class MapRoadControlDto {
  @ApiProperty({
    type: 'integer',
    example: 1000,
    description: '통제 조회 반경(m)',
  })
  radiusM!: number;

  @ApiProperty({ description: '반경 안에 진행 중인 통제가 있는지 (있음/없음)' })
  hasControl!: boolean;

  @ApiProperty({ type: 'integer', example: 1 })
  count!: number;

  @ApiProperty({
    format: 'date-time',
    description: '도로통제를 마지막으로 수집한 시각 (10분 주기)',
  })
  checkedAt!: string;

  @ApiProperty({
    description:
      '수집이 15분 넘게 멈춰 마지막 수집 목록을 대신 보여주는 중이면 true. 이때 `checkedAt` 기준 시각을 함께 표시하세요 (예: "13:04 기준"). 1시간이 넘으면 roadControl 자체가 null',
  })
  isStale!: boolean;

  @ApiProperty({
    type: [MapRoadIncidentDto],
    description: '가까운 순으로 정렬한 진행 중인 통제',
  })
  items!: MapRoadIncidentDto[];
}

export class MapResponseDto {
  @ApiProperty({ format: 'uuid' })
  spaceId!: string;

  @ApiProperty({ format: 'uuid', description: '현재 모임 회차 ID' })
  meetingId!: string;

  @ApiProperty({
    enum: [...MEETING_STATUS_VALUES],
    example: 'CONFIRMED',
    description: MEETING_STATUS_SWAGGER_DESCRIPTION,
  })
  status!: MeetingStatusValue;

  @ApiProperty({
    description: '현재 세션이 모임장인지 (약속 없음 화면 분기용)',
  })
  isHost!: boolean;

  @ApiProperty({
    description:
      '장소가 확정(`CONFIRMED`)되어 지도 정보를 보여줄 수 있으면 true. 확정 전·종료 후(공백기)에는 false이고 나머지 값은 null',
  })
  available!: boolean;

  @ApiProperty({
    description:
      '확정 장소가 서울 안이라 혼잡도·도로통제를 제공하면 true. 서울 밖이면 false("서울 지역만 제공" 안내)',
  })
  supported!: boolean;

  @ApiProperty({
    ...nullableRef(MapCenterDto),
    description: '확정 장소 (available이 false면 null)',
  })
  center!: MapCenterDto | null;

  @ApiProperty({
    ...nullableRef(MapCongestionDto),
    description:
      '확정 장소에서 가장 가까운 서울시 혼잡도 장소(2km 이내)의 혼잡도. 근처 장소가 없거나 서울시 조회에 실패하면 null("혼잡도 정보 없음")',
  })
  congestion!: MapCongestionDto | null;

  @ApiProperty({
    ...nullableRef(MapRoadControlDto),
    description:
      '확정 장소 반경 1km 도로통제. 수집이 1시간 넘게 멈췄거나 조회에 실패하면 null("도로통제 정보 없음")이고, 통제가 없으면 hasControl=false',
  })
  roadControl!: MapRoadControlDto | null;
}
