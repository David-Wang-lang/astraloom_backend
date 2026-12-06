import { config as loadEnv } from 'dotenv'
import { z } from 'zod'

if (process.env.NODE_ENV !== 'test') {
  loadEnv()
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  FRONTEND_URL: z.string().url().default('http://127.0.0.1:5173'),
  PUBLIC_BASE_URL: z.string().url().default('http://127.0.0.1:5173'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  TOKEN_ENCRYPTION_KEY: z.string().min(32, 'TOKEN_ENCRYPTION_KEY must be at least 32 characters'),
  RESUME_STORAGE_PROVIDER: z.enum(['local']).default('local'),
  RESUME_STORAGE_PATH: z.string().min(1).default('./storage/resumes'),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().positive().max(25).default(10),
  RECRUITMENT_EMAIL: z.string().email().default('hello@astraloom.pro'),
  EMAIL_PROVIDER: z.string().default('disabled'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().optional(),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASSWORD: z.string().optional().default(''),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).optional(),
  CLAMAV_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  CLAMAV_PATH: z.string().default('clamscan'),
  PRIVACY_POLICY_VERSION: z.string().default('2026-11-13'),
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n')
  throw new Error(`Invalid environment configuration:\n${details}`)
}

export const env = parsed.data
export const bcryptRounds = env.BCRYPT_ROUNDS ?? (env.NODE_ENV === 'test' ? 4 : 12)
export const maxUploadBytes = env.MAX_UPLOAD_SIZE_MB * 1024 * 1024
