import { BadRequestException } from '@nestjs/common';
import { parseAndValidateValidityRange } from './transformers';

describe('parseAndValidateValidityRange', () => {
  it('accepts valid date ranges and open-ended ranges', () => {
    const res = parseAndValidateValidityRange('2026-01-01T00:00:00.000Z', '2026-12-31T00:00:00.000Z');
    expect(res.validFromDate).toBeInstanceOf(Date);
    expect(res.validUntilDate).toBeInstanceOf(Date);

    const open = parseAndValidateValidityRange(null, undefined);
    expect(open.validFromDate).toBeNull();
    expect(open.validUntilDate).toBeUndefined();
  });

  it('rejects validUntil earlier than or equal to validFrom', () => {
    expect(() =>
      parseAndValidateValidityRange('2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z'),
    ).toThrow(BadRequestException);

    expect(() =>
      parseAndValidateValidityRange('2026-06-10T00:00:00.000Z', '2026-06-01T00:00:00.000Z'),
    ).toThrow(BadRequestException);
  });
});
