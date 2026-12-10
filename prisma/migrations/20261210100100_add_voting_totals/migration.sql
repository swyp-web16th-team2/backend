ALTER TABLE "meeting"
  ADD COLUMN "voting_candidate_totals" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
