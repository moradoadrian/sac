-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('CAR', 'SUV', 'PICKUP', 'MOTORCYCLE', 'VAN', 'OTHER');

-- AlterTable
ALTER TABLE "vehicles" ADD COLUMN     "vehicle_type" "VehicleType" NOT NULL DEFAULT 'CAR';

-- CreateIndex
CREATE INDEX "vehicles_residential_id_is_active_idx" ON "vehicles"("residential_id", "is_active");
