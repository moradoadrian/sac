import { describe, expect, it } from 'vitest';
import { PropertyType, ResidentRelationship, RoleCode } from '@sac/shared-types';
import {
  getValidityBadge,
  PROPERTY_TYPE_LABELS,
  RELATIONSHIP_LABELS,
  ROLE_LABELS,
  slugifyPreview,
} from '@/utils/formatters';

describe('formatters', () => {
  it('generates clean slugs removing accents and special characters', () => {
    expect(slugifyPreview('Condominio Los Álamos — Sección 2')).toBe(
      'condominio-los-alamos-seccion-2',
    );
  });

  it('provides Spanish labels for all domain enums', () => {
    expect(ROLE_LABELS[RoleCode.SUPERADMIN]).toBe('Superadmin');
    expect(ROLE_LABELS[RoleCode.GUARD]).toBe('Vigilante');
    expect(PROPERTY_TYPE_LABELS[PropertyType.APARTMENT]).toBe('Departamento');
    expect(RELATIONSHIP_LABELS[ResidentRelationship.OWNER]).toBe('Propietario');
  });

  it('computes validity badges for active, scheduled, expired, and inactive records', () => {
    const past = '2020-01-01T00:00:00.000Z';
    const future = '2099-01-01T00:00:00.000Z';

    expect(getValidityBadge(false, past, future).label).toBe('Inactivo');
    expect(getValidityBadge(true, future, null).label).toBe('Programado');
    expect(getValidityBadge(true, past, past).label).toBe('Vencido');
    expect(getValidityBadge(true, past, future).label).toBe('Vigente');
  });
});
