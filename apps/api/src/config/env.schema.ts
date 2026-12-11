import { z } from 'zod';

const optionalNonEmpty = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((val) => (typeof val === 'string' && val.trim() === '' ? undefined : val), schema.optional());

export function parseAllowedOrigins(rawAppUrl: string | undefined): string[] {
  const source = rawAppUrl?.trim() || 'http://localhost:5173';
  return source
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0);
}

const commaSeparatedUrls = z
  .string()
  .default('http://localhost:5173')
  .refine(
    (value) => {
      const origins = parseAllowedOrigins(value);
      if (origins.length === 0) return false;
      return origins.every((origin) => {
        try {
          const parsed = new URL(origin);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      });
    },
    { message: 'APP_URL must contain one or more comma-separated http(s) URLs' },
  );

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DIRECT_URL: optionalNonEmpty(z.string().min(1)),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: optionalNonEmpty(z.string().min(32)),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  APP_URL: commaSeparatedUrls,
  COOKIE_SECURE: z
    .preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.enum(['true', 'false']).optional(),
    )
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('lax'),
  VAPID_PUBLIC_KEY: optionalNonEmpty(z.string().min(20)),
  VAPID_PRIVATE_KEY: optionalNonEmpty(z.string().min(20)),
  VAPID_SUBJECT: optionalNonEmpty(z.string().min(5)),
  EMAIL_PROVIDER: z.enum(['console', 'resend']).default('console'),
  EMAIL_FROM: optionalNonEmpty(z.string().min(5)),
  RESEND_API_KEY: optionalNonEmpty(z.string().min(10)),
  RLS_RUNTIME_ROLE: optionalNonEmpty(z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/)),
  RLS_ENFORCE_ROLE: z
    .preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.enum(['true', 'false']).optional(),
    )
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const errors = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${errors}`);
  }
  return parsed.data;
}
