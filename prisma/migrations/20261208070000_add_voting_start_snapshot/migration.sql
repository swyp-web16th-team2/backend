-- AlterTable
ALTER TABLE "meeting" ADD COLUMN     "voting_candidate_ids" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "voting_participant_profile_ids" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "voting_selection_limit" INTEGER;
