-- AlterEnum (additive values preserving existing enums)
ALTER TYPE "AccessPointType" ADD VALUE IF NOT EXISTS 'OTHER';

ALTER TYPE "AccessDeviceType" ADD VALUE IF NOT EXISTS 'CAMERA';
ALTER TYPE "AccessDeviceType" ADD VALUE IF NOT EXISTS 'ACCESS_TERMINAL';
ALTER TYPE "AccessDeviceType" ADD VALUE IF NOT EXISTS 'OTHER';

-- CreateEnum
CREATE TYPE "AccessDeviceStatus" AS ENUM (
  'ONLINE',
  'OFFLINE',
  'MAINTENANCE',
  'INACTIVE'
);

-- AlterTable: access_points (additive columns)
ALTER TABLE "access_points"
  ADD COLUMN "description" VARCHAR(500),
  ADD COLUMN "config" JSONB;

-- AlterTable: access_devices (additive columns)
ALTER TABLE "access_devices"
  ADD COLUMN "operational_status" "AccessDeviceStatus" NOT NULL DEFAULT 'OFFLINE',
  ADD COLUMN "last_seen_at" TIMESTAMP(3),
  ADD COLUMN "config" JSONB;

-- CreateIndex
CREATE INDEX "access_devices_residential_id_is_active_idx"
  ON "access_devices"("residential_id", "is_active");
