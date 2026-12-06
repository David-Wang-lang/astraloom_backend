import { env } from './config/env.js'
import { logger } from './lib/logger.js'
import { prisma } from './lib/prisma.js'
import { createApp } from './app.js'
import { ensureStorageDirs } from './services/storage.js'

const app = createApp()

ensureStorageDirs()
  .then(() => {
    const server = app.listen(env.PORT, '0.0.0.0', () => {
      logger.info({ port: env.PORT }, 'AstraLoom API listening')
    })
    const shutdown = async () => {
      server.close()
      await prisma.$disconnect()
      process.exit(0)
    }
    process.on('SIGINT', () => void shutdown())
    process.on('SIGTERM', () => void shutdown())
  })
  .catch((error) => {
    logger.error({ err: error }, 'failed to start')
    process.exit(1)
  })
