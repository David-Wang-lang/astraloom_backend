import type { NextFunction, Request, Response } from 'express'
import type { ZodTypeAny } from 'zod'
import { z } from 'zod'
import { HttpError, normalizeError, zodError } from './errors.js'
import { logger } from './logger.js'

export function asyncHandler<T extends Request>(
  fn: (req: T, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: T, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next)
  }
}

export function parseOrThrow<S extends ZodTypeAny>(schema: S, data: unknown): z.output<S> {
  const parsed = schema.safeParse(data)
  if (!parsed.success) throw zodError(parsed.error)
  return parsed.data
}

export function sendData(res: Response, data: unknown, status = 200) {
  res.status(status).json({ success: true, data })
}

export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction) {
  const normalized = normalizeError(error)
  if (normalized.status >= 500) {
    logger.error({ err: error, requestId: req.id, path: req.path }, 'request failed')
  }
  res.status(normalized.status).json({
    success: false,
    error: normalized.message,
    ...(normalized.details ? { details: normalized.details } : {}),
    requestId: req.id,
  })
}

export function notFound(req: Request, _res: Response, next: NextFunction) {
  next(new HttpError(404, `No route for ${req.method} ${req.path}`))
}
