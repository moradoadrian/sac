-- CreateEnum
CREATE TYPE "InvitationType" AS ENUM ('SINGLE_USE', 'MULTIPLE_USE');

-- AlterEnum
ALTER TYPE "InvitationStatus" ADD VALUE IF NOT EXISTS 'PENDING';
ALTER TYPE "InvitationStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

-- AlterEnum
ALTER TYPE "InvitationEventType" ADD VALUE IF NOT EXISTS 'TOKEN_REGENERATED';
ALTER TYPE "InvitationEventType" ADD VALUE IF NOT EXISTS 'REJECTED';
ALTER TYPE "InvitationEventType" ADD VALUE IF NOT EXISTS 'CANCELLED';

-- AlterTable
ALTER TABLE "visitors" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "type" "InvitationType" NOT NULL DEFAULT 'SINGLE_USE',
ADD COLUMN     "companions_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "notes" VARCHAR(500),
ADD COLUMN     "cancelled_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "invitation_vehicles" ADD COLUMN     "vehicle_type" "VehicleType";

-- CreateIndex
CREATE INDEX "visitors_residential_id_phone_idx" ON "visitors"("residential_id", "phone");

-- CreateIndex
CREATE INDEX "visitors_residential_id_is_active_idx" ON "visitors"("residential_id", "is_active");

-- CreateIndex
CREATE INDEX "invitations_residential_id_created_by_user_id_idx" ON "invitations"("residential_id", "created_by_user_id");
