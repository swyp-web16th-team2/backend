export interface HistoryConfirmedPlace {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface SpaceHistoryItem {
  meetingId: string;
  name: string;
  scheduledAt: Date;
  endedAt: Date | null;
  expectedMembers: number;
  participantCount: number;
  confirmedPlace: HistoryConfirmedPlace;
}

export interface SpaceHistoryResult {
  spaceId: string;
  items: SpaceHistoryItem[];
}
