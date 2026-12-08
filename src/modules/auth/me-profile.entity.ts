export interface UpdateMyProfileCommand {
  profileId: string;
  spaceId: string;
  nickname?: string;
  photoUrl?: string | null;
}

export interface UpdatedMyProfile {
  id: string;
  spaceId: string;
  nickname: string;
  photoUrl: string | null;
  joinedAt: Date;
}
