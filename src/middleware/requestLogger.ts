import type { NextFunction, Request, Response } from 'express'
import { logger } from '../lib/logger.js'

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const started = Date.now()
  res.on('finish', () => {
    const pathOnly = req.originalUrl.split('?')[0]
    logger.info(
      { requestId: req.id, method: req.method, path: pathOnly, status: res.statusCode, durationMs: Date.now() - started },
      'request',
    )
  })
  next()
}
