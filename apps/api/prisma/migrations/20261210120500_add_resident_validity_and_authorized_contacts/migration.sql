-- AlterTable
ALTER TABLE "property_residents" ADD COLUMN     "valid_from" TIMESTAMP(3),
ADD COLUMN     "valid_until" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "authorized_contacts" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "full_name" VARCHAR(180) NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "email" VARCHAR(255),
    "relationship" VARCHAR(80) NOT NULL,
    "notes" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "valid_from" TIMESTAMP(3),
    "valid_until" TIMESTAMP(3),
    "created_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "authorized_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "authorized_contacts_residential_id_property_id_is_active_idx" ON "authorized_contacts"("residential_id", "property_id", "is_active");

-- CreateIndex
CREATE INDEX "authorized_contacts_residential_id_valid_until_idx" ON "authorized_contacts"("residential_id", "valid_until");

-- CreateIndex
CREATE UNIQUE INDEX "authorized_contacts_id_residential_id_key" ON "authorized_contacts"("id", "residential_id");

-- CreateIndex
CREATE UNIQUE INDEX "authorized_contacts_residential_id_property_id_phone_key" ON "authorized_contacts"("residential_id", "property_id", "phone");

-- CreateIndex
CREATE INDEX "property_residents_residential_id_valid_until_idx" ON "property_residents"("residential_id", "valid_until");

-- AddForeignKey
ALTER TABLE "authorized_contacts" ADD CONSTRAINT "authorized_contacts_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "authorized_contacts" ADD CONSTRAINT "authorized_contacts_property_id_residential_id_fkey" FOREIGN KEY ("property_id", "residential_id") REFERENCES "properties"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "authorized_contacts" ADD CONSTRAINT "authorized_contacts_residential_id_created_by_user_id_fkey" FOREIGN KEY ("residential_id", "created_by_user_id") REFERENCES "residential_members"("residential_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
