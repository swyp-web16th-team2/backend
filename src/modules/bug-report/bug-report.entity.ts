export interface CreateBugReportCommand {
  content: string;
  pagePath: string | null;
  roomId: string | null;
  meetingId: string | null;
  sessionToken: string | null;
  userAgent: string | null;
}

export interface PersistBugReportInput {
  content: string;
  pagePath: string | null;
  roomId: string | null;
  meetingId: string | null;
  profileId: string | null;
  userAgent: string | null;
}

export interface BugReportRecord {
  id: string;
  content: string;
  pagePath: string | null;
  roomId: string | null;
  meetingId: string | null;
  profileId: string | null;
  userAgent: string | null;
  createdAt: Date;
}
