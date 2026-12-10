CREATE TABLE "meeting_ballot" (
  "space_id" UUID NOT NULL,
  "meeting_id" UUID NOT NULL,
  "profile_id" UUID NOT NULL,
  "candidate_ids" UUID[],
  "submitted_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "meeting_ballot_pkey" PRIMARY KEY ("meeting_id", "profile_id"),
  CONSTRAINT "meeting_ballot_meeting_id_space_id_fkey"
    FOREIGN KEY ("meeting_id", "space_id") REFERENCES "meeting"("id", "space_id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "meeting_ballot_profile_id_space_id_fkey"
    FOREIGN KEY ("profile_id", "space_id") REFERENCES "profile"("id", "space_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "meeting_ballot_profile_id_space_id_idx" ON "meeting_ballot"("profile_id", "space_id");

-- Reconstruct the snapshot for rounds opened before FEAT-004 added it.
UPDATE "meeting" m
SET voting_candidate_ids = snapshot.candidate_ids,
    voting_selection_limit = CASE
      WHEN cardinality(snapshot.candidate_ids) <= 4 THEN 1
      WHEN cardinality(snapshot.candidate_ids) <= 8 THEN 2
      ELSE 3 END,
    voting_participant_profile_ids = ARRAY(
      SELECT i.profile_id FROM "meeting_participant_input" i
      WHERE i.meeting_id = m.id
        AND i.starting_point_completed_at <= m.voting_started_at
        AND i.taste_completed_at <= m.voting_started_at
        AND i.place_proposal_completed_at <= m.voting_started_at
      ORDER BY i.profile_id
    )
FROM (
  SELECT id, ARRAY(
    SELECT c.id FROM "place_candidate" c WHERE c.meeting_id = meeting.id
    ORDER BY c.created_at, c.id
  ) AS candidate_ids
  FROM "meeting"
  WHERE status = 'VOTING' AND voting_selection_limit IS NULL
) snapshot
WHERE m.id = snapshot.id;

UPDATE "meeting"
SET voting_ends_at = voting_started_at + INTERVAL '48 hours'
WHERE status = 'VOTING' AND voting_ends_at IS NULL AND voting_started_at IS NOT NULL;
