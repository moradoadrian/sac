-- CreateEnum
CREATE TYPE "AccessEventResult" AS ENUM (
  'AUTHORIZED',
  'DENIED',
  'EXPIRED',
  'REVOKED',
  'ALREADY_USED',
  'LIMIT_REACHED'
);

-- AlterTable: access_events (additive columns for Stage 6 access-control)
ALTER TABLE "access_events"
  ADD COLUMN "vehicle_id" UUID,
  ADD COLUMN "related_entry_event_id" UUID,
  ADD COLUMN "result" "AccessEventResult" NOT NULL DEFAULT 'AUTHORIZED',
  ADD COLUMN "notes" VARCHAR(500),
  ADD COLUMN "metadata" JSONB;

-- CreateIndex (composite uniqueness for tenant-safe self-relation and single-exit guarantee)
CREATE UNIQUE INDEX "access_events_id_residential_id_key"
  ON "access_events"("id", "residential_id");

CREATE UNIQUE INDEX "access_events_related_entry_event_id_residential_id_key"
  ON "access_events"("related_entry_event_id", "residential_id");

-- CreateIndex (operational query performance)
CREATE INDEX "access_events_residential_id_result_occurred_at_idx"
  ON "access_events"("residential_id", "result", "occurred_at");

CREATE INDEX "access_events_residential_id_visitor_id_occurred_at_idx"
  ON "access_events"("residential_id", "visitor_id", "occurred_at");

CREATE INDEX "access_events_residential_id_invitation_id_occurred_at_idx"
  ON "access_events"("residential_id", "invitation_id", "occurred_at");

-- AddForeignKey (composite tenant-safe FK to vehicles)
ALTER TABLE "access_events"
  ADD CONSTRAINT "access_events_vehicle_id_residential_id_fkey"
  FOREIGN KEY ("vehicle_id", "residential_id")
  REFERENCES "vehicles"("id", "residential_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey (composite tenant-safe self-relation to entry access event)
ALTER TABLE "access_events"
  ADD CONSTRAINT "access_events_related_entry_event_id_residential_id_fkey"
  FOREIGN KEY ("related_entry_event_id", "residential_id")
  REFERENCES "access_events"("id", "residential_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
