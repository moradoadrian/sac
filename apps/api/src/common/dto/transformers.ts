import { BadRequestException } from '@nestjs/common';
import { Transform } from 'class-transformer';

/**
 * Transformador seguro para query params booleanos.
 * Evita que ValidationPipe(enableImplicitConversion: true) convierta "false" en true.
 */
export function ToOptionalBoolean() {
  return Transform(({ value, obj, key }) => {
    const raw = obj && key ? obj[key] : value;
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (raw === true || raw === 'true' || raw === '1') return true;
    if (raw === false || raw === 'false' || raw === '0') return false;
    return raw;
  });
}

export function parseAndValidateValidityRange(
  validFrom?: string | Date | null,
  validUntil?: string | Date | null,
): { validFromDate: Date | null | undefined; validUntilDate: Date | null | undefined } {
  const validFromDate =
    validFrom === undefined ? undefined : validFrom === null || validFrom === '' ? null : new Date(validFrom);
  const validUntilDate =
    validUntil === undefined ? undefined : validUntil === null || validUntil === '' ? null : new Date(validUntil);

  if (validFromDate instanceof Date && Number.isNaN(validFromDate.getTime())) {
    throw new BadRequestException('La fecha de inicio de vigencia (validFrom) es inválida');
  }
  if (validUntilDate instanceof Date && Number.isNaN(validUntilDate.getTime())) {
    throw new BadRequestException('La fecha de fin de vigencia (validUntil) es inválida');
  }
  if (validFromDate && validUntilDate && validUntilDate <= validFromDate) {
    throw new BadRequestException(
      'La fecha de fin de vigencia (validUntil) debe ser posterior a la fecha de inicio (validFrom)',
    );
  }

  return { validFromDate, validUntilDate };
}
