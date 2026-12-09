import { z } from 'zod';

/**
 * Single, validated configuration surface (Constitution V/VI; research R-10).
 * All environment access flows through here. The process fails fast at startup
 * if required configuration is missing or invalid. No silent insecure defaults.
 */
const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
    JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
    JWT_EXPIRES_IN: z.string().min(1).default('24h'),
    ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
    APP_ORIGIN: z.string().url().default('http://localhost:5173'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60 * 1000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    MAIL_TRANSPORT: z.enum(['log', 'smtp']).default('log'),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    MAIL_FROM: z.string().optional(),
    INTELLIGENCE_ENABLED: z.enum(['true', 'false']).default('false'),
    ANALYSIS_QUOTA_BYTES: z.coerce.number().int().positive().default(50_000_000),
    RENDER_ANALYSIS_URL: z.string().url().optional(),
    ANALYSIS_SERVICE_SECRET: z.string().min(32).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.MAIL_TRANSPORT === 'smtp') {
      for (const key of [
        'SMTP_HOST',
        'SMTP_PORT',
        'SMTP_USER',
        'SMTP_PASS',
        'MAIL_FROM',
      ] as const) {
        const value = env[key];
        if (value === undefined || value === '') {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when MAIL_TRANSPORT=smtp`,
          });
        }
      }
    }

    if (env.NODE_ENV !== 'production') return;

    // Production must deliver reset links; log transport is a silent dead end.
    if (env.MAIL_TRANSPORT !== 'smtp') {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_TRANSPORT'],
        message: 'MAIL_TRANSPORT must be "smtp" in production',
      });
    }

    // Reset emails must not point at localhost.
    try {
      const host = new URL(env.APP_ORIGIN).hostname;
      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
        ctx.addIssue({
          code: 'custom',
          path: ['APP_ORIGIN'],
          message: 'APP_ORIGIN must be a public origin in production (not localhost)',
        });
      }
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message: 'APP_ORIGIN must be a valid URL in production',
      });
    }
  });

export type MailTransport = 'log' | 'smtp';

export type AppConfig = Readonly<{
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  mongodbUri: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  allowedOrigins: string[];
  appOrigin: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  rateLimit: { windowMs: number; max: number };
  mail: {
    transport: MailTransport;
    smtp: Readonly<{
      host: string;
      port: number;
      user: string;
      pass: string;
      from: string;
    }> | null;
  };
  isProduction: boolean;
  isTest: boolean;
  intelligence: {
    enabled: boolean;
    quotaBytes: number;
    renderUrl?: string;
    serviceSecret?: string;
  };
}>;

function buildConfig(source: NodeJS.ProcessEnv): AppConfig {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid configuration. Fix the environment and restart:\n${issues}`);
  }

  const env = parsed.data;
  const allowedOrigins = env.ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  // On Vercel, preview and production URLs are injected at runtime, so allow them
  // automatically so CORS works without listing every deployment URL.
  for (const key of ['VERCEL_URL', 'VERCEL_BRANCH_URL'] as const) {
    const host = source[key];
    if (host) {
      allowedOrigins.push(`https://${host}`);
    }
  }

  const mail =
    env.MAIL_TRANSPORT === 'smtp'
      ? {
          transport: 'smtp' as const,
          smtp: {
            host: env.SMTP_HOST as string,
            port: env.SMTP_PORT as number,
            user: env.SMTP_USER as string,
            pass: env.SMTP_PASS as string,
            from: env.MAIL_FROM as string,
          },
        }
      : { transport: 'log' as const, smtp: null };

  return Object.freeze({
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    mongodbUri: env.MONGODB_URI,
    jwtSecret: env.JWT_SECRET,
    jwtExpiresIn: env.JWT_EXPIRES_IN,
    allowedOrigins: [...new Set(allowedOrigins)],
    appOrigin: env.APP_ORIGIN.replace(/\/$/, ''),
    logLevel: env.LOG_LEVEL,
    rateLimit: { windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX },
    mail,
    isProduction: env.NODE_ENV === 'production',
    isTest: env.NODE_ENV === 'test',
    intelligence: {
      enabled: env.INTELLIGENCE_ENABLED === 'true',
      quotaBytes: env.ANALYSIS_QUOTA_BYTES,
      renderUrl: env.RENDER_ANALYSIS_URL,
      serviceSecret: env.ANALYSIS_SERVICE_SECRET,
    },
  });
}

export const config: AppConfig = buildConfig(process.env);
