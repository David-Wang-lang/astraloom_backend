import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

export function requestId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.get('x-request-id')
  req.id = incoming && /^[\w.-]{1,80}$/.test(incoming) ? incoming : randomUUID()
  res.setHeader('x-request-id', req.id)
  next()
}
