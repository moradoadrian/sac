-- =============================================================================
-- SAC — PostgreSQL Row Level Security (RLS) Defense-in-Depth Policies
-- =============================================================================
-- Uso con Prisma dentro de transacciones interactivas:
--   await tx.$executeRaw`SELECT set_config('app.current_residential_id', ${residentialId}, true)`;
--   await tx.$executeRaw`SELECT set_config('app.is_platform_admin', ${isPlatformAdmin ? 'true' : 'false'}, true)`;
--
-- Nota importante:
-- 1. En PostgreSQL, los roles con BYPASSRLS (como el owner de la base de datos en Neon)
--    ignoran las políticas RLS salvo que se use un rol de aplicación sin BYPASSRLS o
--    FORCE ROW LEVEL SECURITY con un rol de runtime dedicado.
-- 2. Estas políticas están diseñadas como SEGUNDA CAPA de defensa junto con el
--    aislamiento obligatorio en la capa de aplicación y las FKs compuestas con residential_id.
-- =============================================================================

CREATE OR REPLACE FUNCTION app_current_residential_id() RETURNS uuid AS $$
  SELECT NULLIF(current_setting('app.current_residential_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_is_platform_admin() RETURNS boolean AS $$
  SELECT COALESCE(NULLIF(current_setting('app.is_platform_admin', true), ''), 'false')::boolean;
$$ LANGUAGE sql STABLE;

-- Habilitar RLS en todas las tablas tenant-scoped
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

-- Políticas de aislamiento por tenant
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
       USING (app_is_platform_admin() OR residential_id = app_current_residential_id())
       WITH CHECK (app_is_platform_admin() OR residential_id = app_current_residential_id());',
      tbl, tbl
    );
  END LOOP;
END $$;

DROP POLICY IF EXISTS tenant_isolation_audit_logs ON audit_logs;
CREATE POLICY tenant_isolation_audit_logs ON audit_logs
  USING (
    app_is_platform_admin()
    OR (residential_id IS NOT NULL AND residential_id = app_current_residential_id())
  )
  WITH CHECK (
    app_is_platform_admin()
    OR (residential_id IS NOT NULL AND residential_id = app_current_residential_id())
  );
