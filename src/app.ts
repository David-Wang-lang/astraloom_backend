import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { env } from './config/env.js'
import { errorHandler, notFound } from './lib/http.js'
import { prisma } from './lib/prisma.js'
import { requestId } from './middleware/requestId.js'
import { requestLogger } from './middleware/requestLogger.js'
import { adminRouter } from './routes/admin.js'
import { authRouter } from './routes/auth.js'
import { publicRouter } from './routes/public.js'

export function createApp() {
  const app = express()
  if (env.NODE_ENV === 'production') app.set('trust proxy', 1)
  app.disable('x-powered-by')
  app.use(requestId)
  app.use(helmet())
  app.use(
    cors({
      origin: [env.FRONTEND_URL, env.PUBLIC_BASE_URL],
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id'],
    }),
  )
  app.use(express.json({ limit: '1mb' }))
  app.use(requestLogger)

  const mount = (prefix: string) => {
    app.get(`${prefix}/health`, async (_req, res, next) => {
      try {
        await prisma.$queryRaw`SELECT 1`
        res.json({ success: true, data: { status: 'ok' } })
      } catch (error) {
        next(error)
      }
    })
    app.use(`${prefix}/auth`, authRouter)
    app.use(prefix, publicRouter)
    app.use(`${prefix}/admin`, adminRouter)
  }

  mount('/api')
  mount('/api/v1')
  app.use(notFound)
  app.use(errorHandler)
  return app
}
