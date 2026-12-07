-- CreateEnum
CREATE TYPE "meeting_status" AS ENUM ('COLLECTING', 'VOTING', 'VOTE_CLOSED', 'CONFIRMED', 'ENDED');

-- CreateEnum
CREATE TYPE "candidate_source" AS ENUM ('USER', 'AI');

-- CreateTable
CREATE TABLE "space" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "owner_profile_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "space_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile" (
    "id" UUID NOT NULL,
    "space_id" UUID NOT NULL,
    "nickname" TEXT NOT NULL,
    "photo_url" TEXT,
    "pin_hash" TEXT NOT NULL,
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "profile_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting" (
    "id" UUID NOT NULL,
    "space_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL,
    "expected_members" INTEGER NOT NULL,
    "status" "meeting_status" NOT NULL DEFAULT 'COLLECTING',
    "shared_at" TIMESTAMPTZ(3),
    "voting_started_at" TIMESTAMPTZ(3),
    "voting_ends_at" TIMESTAMPTZ(3),
    "voting_ended_at" TIMESTAMPTZ(3),
    "confirmed_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "confirmed_candidate_id" UUID,
    "confirmed_place_name" TEXT,
    "confirmed_place_address" TEXT,
    "confirmed_place_lat" DOUBLE PRECISION,
    "confirmed_place_lng" DOUBLE PRECISION,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "meeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_participant_input" (
    "id" UUID NOT NULL,
    "space_id" UUID NOT NULL,
    "meeting_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "starting_point_name" TEXT,
    "starting_point_address" TEXT,
    "starting_point_lat" DOUBLE PRECISION,
    "starting_point_lng" DOUBLE PRECISION,
    "starting_point_completed_at" TIMESTAMPTZ(3),
    "tastes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "taste_completed_at" TIMESTAMPTZ(3),
    "proposed_candidate_id" UUID,
    "place_proposal_skipped" BOOLEAN NOT NULL DEFAULT false,
    "place_proposal_completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "meeting_participant_input_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "place_candidate" (
    "id" UUID NOT NULL,
    "meeting_id" UUID NOT NULL,
    "source_type" "candidate_source" NOT NULL,
    "ai_category" TEXT,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "address" TEXT NOT NULL,
    "subway_line" TEXT,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "external_place_id" TEXT,
    "created_by_profile_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "place_candidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "space_owner_profile_id_key" ON "space"("owner_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "space_owner_profile_id_id_key" ON "space"("owner_profile_id", "id");

-- CreateIndex
CREATE INDEX "profile_space_id_idx" ON "profile"("space_id");

-- CreateIndex
CREATE UNIQUE INDEX "profile_id_space_id_key" ON "profile"("id", "space_id");

-- CreateIndex
CREATE UNIQUE INDEX "profile_space_id_nickname_key" ON "profile"("space_id", "nickname");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_hash_key" ON "session"("token_hash");

-- CreateIndex
CREATE INDEX "session_profile_id_idx" ON "session"("profile_id");

-- CreateIndex
CREATE INDEX "session_expires_at_idx" ON "session"("expires_at");

-- CreateIndex
CREATE INDEX "meeting_space_id_created_at_idx" ON "meeting"("space_id", "created_at");

-- CreateIndex
CREATE INDEX "meeting_space_id_status_idx" ON "meeting"("space_id", "status");

-- CreateIndex
CREATE INDEX "meeting_confirmed_candidate_id_idx" ON "meeting"("confirmed_candidate_id");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_id_space_id_key" ON "meeting"("id", "space_id");

-- CreateIndex
CREATE INDEX "meeting_participant_input_meeting_id_space_id_idx" ON "meeting_participant_input"("meeting_id", "space_id");

-- CreateIndex
CREATE INDEX "meeting_participant_input_profile_id_space_id_idx" ON "meeting_participant_input"("profile_id", "space_id");

-- CreateIndex
CREATE INDEX "meeting_participant_input_proposed_candidate_id_idx" ON "meeting_participant_input"("proposed_candidate_id");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_participant_input_meeting_id_profile_id_key" ON "meeting_participant_input"("meeting_id", "profile_id");

-- CreateIndex
CREATE INDEX "place_candidate_meeting_id_idx" ON "place_candidate"("meeting_id");

-- CreateIndex
CREATE INDEX "place_candidate_created_by_profile_id_idx" ON "place_candidate"("created_by_profile_id");

-- CreateIndex
CREATE UNIQUE INDEX "place_candidate_id_meeting_id_key" ON "place_candidate"("id", "meeting_id");

-- CreateIndex
CREATE UNIQUE INDEX "place_candidate_meeting_id_external_place_id_key" ON "place_candidate"("meeting_id", "external_place_id");

-- AddForeignKey
ALTER TABLE "space" ADD CONSTRAINT "space_owner_profile_id_id_fkey" FOREIGN KEY ("owner_profile_id", "id") REFERENCES "profile"("id", "space_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile" ADD CONSTRAINT "profile_space_id_fkey" FOREIGN KEY ("space_id") REFERENCES "space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting" ADD CONSTRAINT "meeting_space_id_fkey" FOREIGN KEY ("space_id") REFERENCES "space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting" ADD CONSTRAINT "meeting_confirmed_candidate_id_id_fkey" FOREIGN KEY ("confirmed_candidate_id", "id") REFERENCES "place_candidate"("id", "meeting_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_participant_input" ADD CONSTRAINT "meeting_participant_input_meeting_id_space_id_fkey" FOREIGN KEY ("meeting_id", "space_id") REFERENCES "meeting"("id", "space_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_participant_input" ADD CONSTRAINT "meeting_participant_input_profile_id_space_id_fkey" FOREIGN KEY ("profile_id", "space_id") REFERENCES "profile"("id", "space_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meeting_participant_input" ADD CONSTRAINT "meeting_participant_input_proposed_candidate_id_meeting_id_fkey" FOREIGN KEY ("proposed_candidate_id", "meeting_id") REFERENCES "place_candidate"("id", "meeting_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "place_candidate" ADD CONSTRAINT "place_candidate_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "place_candidate" ADD CONSTRAINT "place_candidate_created_by_profile_id_fkey" FOREIGN KEY ("created_by_profile_id") REFERENCES "profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- EnableRowLevelSecurity
ALTER TABLE "space" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "profile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meeting" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meeting_participant_input" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "place_candidate" ENABLE ROW LEVEL SECURITY;
