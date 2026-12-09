-- CreateEnum
CREATE TYPE "congestion_level" AS ENUM ('RELAXED', 'NORMAL', 'SLIGHTLY_CROWDED', 'CROWDED');

-- CreateEnum
CREATE TYPE "road_incident_type" AS ENUM ('ACCIDENT', 'CONSTRUCTION', 'RALLY_EVENT', 'ETC');

-- CreateTable
CREATE TABLE "seoul_area" (
    "area_code" TEXT NOT NULL,
    "area_name" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "seoul_area_pkey" PRIMARY KEY ("area_code")
);

-- CreateTable
CREATE TABLE "area_congestion" (
    "id" UUID NOT NULL,
    "area_code" TEXT NOT NULL,
    "level" "congestion_level" NOT NULL,
    "message" TEXT,
    "population_min" INTEGER,
    "population_max" INTEGER,
    "measured_at" TIMESTAMPTZ(3) NOT NULL,
    "collected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "area_congestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "road_incident" (
    "id" UUID NOT NULL,
    "acc_id" TEXT NOT NULL,
    "acc_type" TEXT NOT NULL,
    "acc_dtype" TEXT NOT NULL,
    "type" "road_incident_type" NOT NULL,
    "description" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "expected_clear_at" TIMESTAMPTZ(3),
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "road_incident_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "area_congestion_measured_at_idx" ON "area_congestion"("measured_at");

-- CreateIndex
CREATE UNIQUE INDEX "area_congestion_area_code_measured_at_key" ON "area_congestion"("area_code", "measured_at");

-- CreateIndex
CREATE UNIQUE INDEX "road_incident_acc_id_key" ON "road_incident"("acc_id");

-- CreateIndex
CREATE INDEX "road_incident_last_seen_at_idx" ON "road_incident"("last_seen_at");

-- AddForeignKey
ALTER TABLE "area_congestion" ADD CONSTRAINT "area_congestion_area_code_fkey" FOREIGN KEY ("area_code") REFERENCES "seoul_area"("area_code") ON DELETE CASCADE ON UPDATE CASCADE;
