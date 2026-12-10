-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM (
  'VISITOR_ARRIVED',
  'VISITOR_LEFT',
  'ACCESS_DENIED',
  'SYSTEM'
);

-- CreateTable: notifications
CREATE TABLE "notifications" (
  "id" UUID NOT NULL,
  "residential_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "property_id" UUID,
  "access_event_id" UUID,
  "type" "NotificationType" NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "message" VARCHAR(500) NOT NULL,
  "is_read" BOOLEAN NOT NULL DEFAULT false,
  "read_at" TIMESTAMP(3),
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex (anti-duplicados por evento, tipo, usuario y residencial)
CREATE UNIQUE INDEX "notifications_residential_id_user_id_access_event_id_type_key"
  ON "notifications"("residential_id", "user_id", "access_event_id", "type");

-- CreateIndex (consultas del centro de notificaciones)
CREATE INDEX "notifications_user_id_residential_id_is_read_created_at_idx"
  ON "notifications"("user_id", "residential_id", "is_read", "created_at");

CREATE INDEX "notifications_residential_id_property_id_created_at_idx"
  ON "notifications"("residential_id", "property_id", "created_at");

-- AddForeignKey (integridad multi-tenant con claves compuestas)
ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_residential_id_fkey"
  FOREIGN KEY ("residential_id")
  REFERENCES "residentials"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_user_id_fkey"
  FOREIGN KEY ("user_id")
  REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_property_id_residential_id_fkey"
  FOREIGN KEY ("property_id", "residential_id")
  REFERENCES "properties"("id", "residential_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_access_event_id_residential_id_fkey"
  FOREIGN KEY ("access_event_id", "residential_id")
  REFERENCES "access_events"("id", "residential_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
