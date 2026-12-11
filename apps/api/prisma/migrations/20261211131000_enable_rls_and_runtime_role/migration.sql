-- =============================================================================
-- SAC — Etapa 10: PostgreSQL Row Level Security (RLS) en Runtime + Rol NOBYPASSRLS
-- Migración aditiva y segura para Neon PostgreSQL 18 (rama development).
-- No elimina datos ni modifica tablas existentes; habilita RLS como segunda capa
-- de defensa y crea el rol NOLOGIN NOBYPASSRLS `sac_app_runtime` para activarlo
-- por transacción mediante `SET LOCAL ROLE sac_app_runtime`.
-- =============================================================================

-- 1. Funciones helper para leer contexto transaccional (SET LOCAL / set_config(..., true))
CREATE OR REPLACE FUNCTION app_current_residential_id() RETURNS uuid AS $$
  SELECT NULLIF(current_setting('app.current_residential_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_is_platform_admin() RETURNS boolean AS $$
  SELECT COALESCE(NULLIF(current_setting('app.is_platform_admin', true), ''), 'false')::boolean;
$$ LANGUAGE sql STABLE;

-- 2. Rol de runtime dedicado SIN BYPASSRLS (activable únicamente dentro de transacciones)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sac_app_runtime') THEN
    CREATE ROLE sac_app_runtime NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  ELSE
    ALTER ROLE sac_app_runtime NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;

  -- Permite que el rol de conexión de Prisma ejecute `SET LOCAL ROLE sac_app_runtime`
  EXECUTE format('GRANT sac_app_runtime TO %I', current_user);
END $$;

-- 3. Permisos mínimos necesarios para el rol de runtime sobre el esquema public
GRANT USAGE ON SCHEMA public TO sac_app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sac_app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sac_app_runtime;
GRANT EXECUTE ON FUNCTION app_current_residential_id() TO sac_app_runtime;
GRANT EXECUTE ON FUNCTION app_is_platform_admin() TO sac_app_runtime;

-- El rol de runtime nunca debe leer ni modificar metadatos de migraciones Prisma
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = '_prisma_migrations'
  ) THEN
    REVOKE ALL ON TABLE "_prisma_migrations" FROM sac_app_runtime;
  END IF;
END $$;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sac_app_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO sac_app_runtime;

-- 4. Habilitar RLS en todas las tablas con ámbito de residencial (17 tablas)
ALTER TABLE residential_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE property_residents ENABLE ROW LEVEL SECURITY;
ALTER TABLE authorized_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitation_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitation_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- 5. Políticas de aislamiento estricto por tenant (SELECT, INSERT, UPDATE, DELETE)
DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'residential_members',
    'member_roles',
    'properties',
    'property_residents',
    'authorized_contacts',
    'vehicles',
    'visitors',
    'invitations',
    'invitation_tokens',
    'invitation_vehicles',
    'invitation_events',
    'access_points',
    'access_devices',
    'access_events',
    'notifications',
    'push_subscriptions'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I
       FOR ALL
       USING (app_is_platform_admin() OR residential_id = app_current_residential_id())
       WITH CHECK (app_is_platform_admin() OR residential_id = app_current_residential_id());',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Política para audit_logs (permite eventos globales solo a platform admin; eventos de residencial solo al tenant activo)
DROP POLICY IF EXISTS tenant_isolation_audit_logs ON audit_logs;
CREATE POLICY tenant_isolation_audit_logs ON audit_logs
  FOR ALL
  USING (
    app_is_platform_admin()
    OR (residential_id IS NOT NULL AND residential_id = app_current_residential_id())
  )
  WITH CHECK (
    app_is_platform_admin()
    OR (residential_id IS NOT NULL AND residential_id = app_current_residential_id())
  );
