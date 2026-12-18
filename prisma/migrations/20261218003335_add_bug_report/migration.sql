-- CreateTable
CREATE TABLE "bug_report" (
    "id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "page_path" TEXT,
    "room_id" UUID,
    "meeting_id" UUID,
    "profile_id" UUID,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bug_report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bug_report_created_at_idx" ON "bug_report"("created_at");

-- CreateIndex
CREATE INDEX "bug_report_room_id_idx" ON "bug_report"("room_id");

-- CreateIndex
CREATE INDEX "bug_report_profile_id_idx" ON "bug_report"("profile_id");
