import { execSync } from 'node:child_process'
import { rm } from 'node:fs/promises'

execSync('npx prisma migrate deploy', {
  stdio: 'inherit',
  env: process.env,
})

await rm(new URL('../storage/test-resumes', import.meta.url), { recursive: true, force: true })
