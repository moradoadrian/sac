-- CreateTable: push_subscriptions (PWA Web Push multi-tenant & multi-device)
CREATE TABLE "push_subscriptions" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "residential_id" UUID NOT NULL,
  "endpoint" VARCHAR(1024) NOT NULL,
  "p256dh" VARCHAR(255) NOT NULL,
  "auth" VARCHAR(255) NOT NULL,
  "user_agent" VARCHAR(255),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "last_used_at" TIMESTAMP(3),
  "revoked_at" TIMESTAMP(3),

  CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex (unicidad estricta por endpoint)
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key"
  ON "push_subscriptions"("endpoint");

-- CreateIndex (consultas por usuario, residencial y estado activo)
CREATE INDEX "push_subscriptions_user_id_residential_id_revoked_at_idx"
  ON "push_subscriptions"("user_id", "residential_id", "revoked_at");

CREATE INDEX "push_subscriptions_residential_id_revoked_at_idx"
  ON "push_subscriptions"("residential_id", "revoked_at");

-- AddForeignKey
ALTER TABLE "push_subscriptions"
  ADD CONSTRAINT "push_subscriptions_user_id_fkey"
  FOREIGN KEY ("user_id")
  REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "push_subscriptions"
  ADD CONSTRAINT "push_subscriptions_residential_id_fkey"
  FOREIGN KEY ("residential_id")
  REFERENCES "residentials"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
