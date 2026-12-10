import { parseAllowedOrigins, validateEnv } from './env.schema';

describe('env.schema (Railway & Vercel production readiness)', () => {
  const baseEnv = {
    DATABASE_URL: 'postgresql://user:pass@host/neondb?sslmode=require',
    JWT_SECRET: 'a'.repeat(40),
  };

  it('accepts multiple comma-separated APP_URL origins and trims trailing slashes', () => {
    const parsed = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      PORT: '8080',
      APP_URL: 'https://sac.vercel.app/, https://sac-preview.vercel.app ',
      COOKIE_SAME_SITE: 'none',
      COOKIE_SECURE: 'true',
    });

    expect(parsed.PORT).toBe(8080);
    expect(parsed.COOKIE_SECURE).toBe(true);
    expect(parsed.COOKIE_SAME_SITE).toBe('none');
    expect(parseAllowedOrigins(parsed.APP_URL)).toEqual([
      'https://sac.vercel.app',
      'https://sac-preview.vercel.app',
    ]);
  });

  it('keeps COOKIE_SECURE undefined when omitted so NODE_ENV=production enables Secure automatically', () => {
    const parsed = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
    });
    expect(parsed.COOKIE_SECURE).toBeUndefined();
  });

  it('rejects invalid APP_URL entries', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        APP_URL: 'https://sac.vercel.app,not-a-valid-url',
      }),
    ).toThrow(/Invalid environment configuration/);
  });
});
