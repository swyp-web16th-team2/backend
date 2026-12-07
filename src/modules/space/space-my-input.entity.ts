import type { MeetingStatusValue } from '../auth/auth.entity.js';

export interface StartingPointInput {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface ProposedPlaceInput {
  name: string;
  address: string;
  category: string | null;
  subwayLine: string | null;
  latitude: number;
  longitude: number;
  externalPlaceId: string | null;
}

export interface UpsertMyInputCommand {
  spaceId: string;
  profileId: string;
  startingPoint: StartingPointInput;
  tastes: string[];
  proposedPlace: ProposedPlaceInput | null;
}

export interface MyInputStartingPoint {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  completedAt: Date;
}

export interface MyInputProposedPlace {
  candidateId: string;
  name: string;
  category: string | null;
  address: string;
  subwayLine: string | null;
  latitude: number;
  longitude: number;
  externalPlaceId: string | null;
}

export interface MeetingInputProgress {
  expectedMembers: number;
  completedMembers: number;
}

export interface MyInputResult {
  spaceId: string;
  meetingId: string;
  meetingStatus: MeetingStatusValue;
  completed: boolean;
  startingPoint: MyInputStartingPoint | null;
  tastes: string[];
  tasteCompletedAt: Date | null;
  proposedPlace: MyInputProposedPlace | null;
  placeProposalSkipped: boolean;
  placeProposalCompletedAt: Date | null;
  progress: MeetingInputProgress;
}
