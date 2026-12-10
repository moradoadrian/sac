-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "PropertyType" AS ENUM ('HOUSE', 'APARTMENT', 'LOT', 'COMMERCIAL');

-- CreateEnum
CREATE TYPE "ResidentRelationship" AS ENUM ('OWNER', 'FAMILY', 'TENANT');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('ACTIVE', 'USED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "InvitationEventType" AS ENUM ('CREATED', 'TOKEN_GENERATED', 'VALIDATED', 'USED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "AccessPointType" AS ENUM ('MAIN_GATE', 'PEDESTRIAN', 'SERVICE', 'PARKING');

-- CreateEnum
CREATE TYPE "AccessDeviceType" AS ENUM ('QR_SCANNER', 'TABLET', 'BARRIER_CONTROLLER', 'LPR_CAMERA');

-- CreateEnum
CREATE TYPE "AccessDirection" AS ENUM ('ENTRY', 'EXIT');

-- CreateEnum
CREATE TYPE "AccessMethod" AS ENUM ('QR', 'MANUAL', 'RESIDENT_TAG');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "first_name" VARCHAR(100) NOT NULL,
    "last_name" VARCHAR(100) NOT NULL,
    "phone" VARCHAR(30),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_admins" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "notes" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "active_residential_id" UUID,
    "token_hash" VARCHAR(128) NOT NULL,
    "user_agent" VARCHAR(512),
    "ip_address" VARCHAR(64),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "refresh_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "residentials" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "address" VARCHAR(300),
    "city" VARCHAR(100),
    "state" VARCHAR(100),
    "country" VARCHAR(60) DEFAULT 'MX',
    "postal_code" VARCHAR(20),
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'America/Mexico_City',
    "contact_email" VARCHAR(255),
    "contact_phone" VARCHAR(30),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "residentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "residential_members" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "residential_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(300),
    "is_system" BOOLEAN NOT NULL DEFAULT true,
    "residential_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "resource" VARCHAR(50) NOT NULL,
    "action" VARCHAR(50) NOT NULL,
    "description" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_roles" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "properties" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "identifier" VARCHAR(60) NOT NULL,
    "type" "PropertyType" NOT NULL DEFAULT 'HOUSE',
    "street" VARCHAR(150),
    "building" VARCHAR(80),
    "floor" VARCHAR(30),
    "notes" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "properties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "property_residents" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "relationship" "ResidentRelationship" NOT NULL DEFAULT 'OWNER',
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "can_create_invitations" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "property_residents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "property_id" UUID,
    "owner_user_id" UUID NOT NULL,
    "license_plate" VARCHAR(20) NOT NULL,
    "brand" VARCHAR(60),
    "model" VARCHAR(60),
    "color" VARCHAR(40),
    "year" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visitors" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "full_name" VARCHAR(180) NOT NULL,
    "phone" VARCHAR(30),
    "email" VARCHAR(255),
    "document_type" VARCHAR(40),
    "document_last4" VARCHAR(10),
    "notes" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visitors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "visitor_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'ACTIVE',
    "valid_from" TIMESTAMP(3) NOT NULL,
    "valid_until" TIMESTAMP(3) NOT NULL,
    "max_entries" INTEGER NOT NULL DEFAULT 1,
    "entries_count" INTEGER NOT NULL DEFAULT 0,
    "purpose" VARCHAR(200),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitation_tokens" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "invitation_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitation_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitation_vehicles" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "invitation_id" UUID NOT NULL,
    "license_plate" VARCHAR(20) NOT NULL,
    "brand" VARCHAR(60),
    "model" VARCHAR(60),
    "color" VARCHAR(40),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitation_vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitation_events" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "invitation_id" UUID NOT NULL,
    "event_type" "InvitationEventType" NOT NULL,
    "actor_user_id" UUID,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_points" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" "AccessPointType" NOT NULL DEFAULT 'MAIN_GATE',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "access_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_devices" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "access_point_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "serial_number" VARCHAR(100),
    "device_type" "AccessDeviceType" NOT NULL DEFAULT 'QR_SCANNER',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "access_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_events" (
    "id" UUID NOT NULL,
    "residential_id" UUID NOT NULL,
    "access_point_id" UUID NOT NULL,
    "access_device_id" UUID,
    "invitation_id" UUID,
    "property_id" UUID,
    "visitor_id" UUID,
    "guard_user_id" UUID,
    "direction" "AccessDirection" NOT NULL,
    "method" "AccessMethod" NOT NULL DEFAULT 'QR',
    "license_plate" VARCHAR(20),
    "manual_justification" VARCHAR(500),
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "residential_id" UUID,
    "actor_user_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "entity_type" VARCHAR(80) NOT NULL,
    "entity_id" VARCHAR(64),
    "metadata" JSONB,
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(512),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_is_active_idx" ON "users"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "platform_admins_user_id_key" ON "platform_admins"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_sessions_token_hash_key" ON "refresh_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_sessions_user_id_revoked_at_idx" ON "refresh_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "refresh_sessions_expires_at_idx" ON "refresh_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_expires_at_idx" ON "password_reset_tokens"("user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "residentials_slug_key" ON "residentials"("slug");

-- CreateIndex
CREATE INDEX "residentials_is_active_idx" ON "residentials"("is_active");

-- CreateIndex
CREATE INDEX "residential_members_user_id_status_idx" ON "residential_members"("user_id", "status");

-- CreateIndex
CREATE INDEX "residential_members_residential_id_status_idx" ON "residential_members"("residential_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "residential_members_id_residential_id_key" ON "residential_members"("id", "residential_id");

-- CreateIndex
CREATE UNIQUE INDEX "residential_members_residential_id_user_id_key" ON "residential_members"("residential_id", "user_id");

-- CreateIndex
CREATE INDEX "roles_code_idx" ON "roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_residential_id_key" ON "roles"("code", "residential_id");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE INDEX "permissions_resource_idx" ON "permissions"("resource");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_role_id_permission_id_key" ON "role_permissions"("role_id", "permission_id");

-- CreateIndex
CREATE INDEX "member_roles_residential_id_member_id_idx" ON "member_roles"("residential_id", "member_id");

-- CreateIndex
CREATE UNIQUE INDEX "member_roles_member_id_role_id_key" ON "member_roles"("member_id", "role_id");

-- CreateIndex
CREATE INDEX "properties_residential_id_is_active_idx" ON "properties"("residential_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "properties_id_residential_id_key" ON "properties"("id", "residential_id");

-- CreateIndex
CREATE UNIQUE INDEX "properties_residential_id_identifier_key" ON "properties"("residential_id", "identifier");

-- CreateIndex
CREATE INDEX "property_residents_residential_id_property_id_is_active_idx" ON "property_residents"("residential_id", "property_id", "is_active");

-- CreateIndex
CREATE INDEX "property_residents_residential_id_user_id_is_active_idx" ON "property_residents"("residential_id", "user_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "property_residents_residential_id_property_id_user_id_key" ON "property_residents"("residential_id", "property_id", "user_id");

-- CreateIndex
CREATE INDEX "vehicles_residential_id_property_id_idx" ON "vehicles"("residential_id", "property_id");

-- CreateIndex
CREATE INDEX "vehicles_residential_id_owner_user_id_idx" ON "vehicles"("residential_id", "owner_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_id_residential_id_key" ON "vehicles"("id", "residential_id");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_residential_id_license_plate_key" ON "vehicles"("residential_id", "license_plate");

-- CreateIndex
CREATE INDEX "visitors_residential_id_full_name_idx" ON "visitors"("residential_id", "full_name");

-- CreateIndex
CREATE UNIQUE INDEX "visitors_id_residential_id_key" ON "visitors"("id", "residential_id");

-- CreateIndex
CREATE INDEX "invitations_residential_id_status_valid_until_idx" ON "invitations"("residential_id", "status", "valid_until");

-- CreateIndex
CREATE INDEX "invitations_residential_id_property_id_idx" ON "invitations"("residential_id", "property_id");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_id_residential_id_key" ON "invitations"("id", "residential_id");

-- CreateIndex
CREATE UNIQUE INDEX "invitation_tokens_token_hash_key" ON "invitation_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "invitation_tokens_residential_id_invitation_id_idx" ON "invitation_tokens"("residential_id", "invitation_id");

-- CreateIndex
CREATE INDEX "invitation_tokens_expires_at_idx" ON "invitation_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "invitation_vehicles_residential_id_invitation_id_idx" ON "invitation_vehicles"("residential_id", "invitation_id");

-- CreateIndex
CREATE INDEX "invitation_vehicles_residential_id_license_plate_idx" ON "invitation_vehicles"("residential_id", "license_plate");

-- CreateIndex
CREATE INDEX "invitation_events_residential_id_invitation_id_created_at_idx" ON "invitation_events"("residential_id", "invitation_id", "created_at");

-- CreateIndex
CREATE INDEX "access_points_residential_id_is_active_idx" ON "access_points"("residential_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "access_points_id_residential_id_key" ON "access_points"("id", "residential_id");

-- CreateIndex
CREATE UNIQUE INDEX "access_points_residential_id_code_key" ON "access_points"("residential_id", "code");

-- CreateIndex
CREATE INDEX "access_devices_residential_id_access_point_id_idx" ON "access_devices"("residential_id", "access_point_id");

-- CreateIndex
CREATE UNIQUE INDEX "access_devices_id_residential_id_key" ON "access_devices"("id", "residential_id");

-- CreateIndex
CREATE UNIQUE INDEX "access_devices_residential_id_serial_number_key" ON "access_devices"("residential_id", "serial_number");

-- CreateIndex
CREATE INDEX "access_events_residential_id_occurred_at_idx" ON "access_events"("residential_id", "occurred_at");

-- CreateIndex
CREATE INDEX "access_events_residential_id_direction_occurred_at_idx" ON "access_events"("residential_id", "direction", "occurred_at");

-- CreateIndex
CREATE INDEX "access_events_residential_id_property_id_occurred_at_idx" ON "access_events"("residential_id", "property_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_residential_id_created_at_idx" ON "audit_logs"("residential_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- AddForeignKey
ALTER TABLE "platform_admins" ADD CONSTRAINT "platform_admins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_sessions" ADD CONSTRAINT "refresh_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_sessions" ADD CONSTRAINT "refresh_sessions_active_residential_id_fkey" FOREIGN KEY ("active_residential_id") REFERENCES "residentials"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "residential_members" ADD CONSTRAINT "residential_members_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "residential_members" ADD CONSTRAINT "residential_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_roles" ADD CONSTRAINT "member_roles_member_id_residential_id_fkey" FOREIGN KEY ("member_id", "residential_id") REFERENCES "residential_members"("id", "residential_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_roles" ADD CONSTRAINT "member_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "properties" ADD CONSTRAINT "properties_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_residents" ADD CONSTRAINT "property_residents_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_residents" ADD CONSTRAINT "property_residents_property_id_residential_id_fkey" FOREIGN KEY ("property_id", "residential_id") REFERENCES "properties"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_residents" ADD CONSTRAINT "property_residents_residential_id_user_id_fkey" FOREIGN KEY ("residential_id", "user_id") REFERENCES "residential_members"("residential_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_property_id_residential_id_fkey" FOREIGN KEY ("property_id", "residential_id") REFERENCES "properties"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_residential_id_owner_user_id_fkey" FOREIGN KEY ("residential_id", "owner_user_id") REFERENCES "residential_members"("residential_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visitors" ADD CONSTRAINT "visitors_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_property_id_residential_id_fkey" FOREIGN KEY ("property_id", "residential_id") REFERENCES "properties"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_visitor_id_residential_id_fkey" FOREIGN KEY ("visitor_id", "residential_id") REFERENCES "visitors"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_residential_id_created_by_user_id_fkey" FOREIGN KEY ("residential_id", "created_by_user_id") REFERENCES "residential_members"("residential_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation_tokens" ADD CONSTRAINT "invitation_tokens_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation_tokens" ADD CONSTRAINT "invitation_tokens_invitation_id_residential_id_fkey" FOREIGN KEY ("invitation_id", "residential_id") REFERENCES "invitations"("id", "residential_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation_vehicles" ADD CONSTRAINT "invitation_vehicles_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation_vehicles" ADD CONSTRAINT "invitation_vehicles_invitation_id_residential_id_fkey" FOREIGN KEY ("invitation_id", "residential_id") REFERENCES "invitations"("id", "residential_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation_events" ADD CONSTRAINT "invitation_events_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation_events" ADD CONSTRAINT "invitation_events_invitation_id_residential_id_fkey" FOREIGN KEY ("invitation_id", "residential_id") REFERENCES "invitations"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_points" ADD CONSTRAINT "access_points_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_devices" ADD CONSTRAINT "access_devices_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_devices" ADD CONSTRAINT "access_devices_access_point_id_residential_id_fkey" FOREIGN KEY ("access_point_id", "residential_id") REFERENCES "access_points"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_access_point_id_residential_id_fkey" FOREIGN KEY ("access_point_id", "residential_id") REFERENCES "access_points"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_access_device_id_residential_id_fkey" FOREIGN KEY ("access_device_id", "residential_id") REFERENCES "access_devices"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_invitation_id_residential_id_fkey" FOREIGN KEY ("invitation_id", "residential_id") REFERENCES "invitations"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_property_id_residential_id_fkey" FOREIGN KEY ("property_id", "residential_id") REFERENCES "properties"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_visitor_id_residential_id_fkey" FOREIGN KEY ("visitor_id", "residential_id") REFERENCES "visitors"("id", "residential_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_residential_id_guard_user_id_fkey" FOREIGN KEY ("residential_id", "guard_user_id") REFERENCES "residential_members"("residential_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_residential_id_fkey" FOREIGN KEY ("residential_id") REFERENCES "residentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

