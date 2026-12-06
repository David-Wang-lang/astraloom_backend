import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    hookTimeout: 30000,
    testTimeout: 20000,
    setupFiles: ['./tests/setup.ts'],
    env: {
      NODE_ENV: 'test',
      PORT: '5000',
      DATABASE_URL: 'postgresql://saulpellotvendrell@127.0.0.1:5432/astraloom_test',
      FRONTEND_URL: 'http://127.0.0.1:5173',
      PUBLIC_BASE_URL: 'http://127.0.0.1:5173',
      SESSION_SECRET: 'test-session-secret-must-be-at-least-32',
      TOKEN_ENCRYPTION_KEY: 'test-token-encryption-key-32-chars-min',
      RESUME_STORAGE_PROVIDER: 'local',
      RESUME_STORAGE_PATH: './storage/test-resumes',
      MAX_UPLOAD_SIZE_MB: '10',
      RECRUITMENT_EMAIL: 'recruiting@astraloom.pro',
      EMAIL_PROVIDER: 'disabled',
      LOG_LEVEL: 'silent',
      BCRYPT_ROUNDS: '4',
      CLAMAV_ENABLED: 'false',
    },
  },
})
