import type { NextFunction, Request, Response } from 'express'
import type { UserRole } from '@prisma/client'
import { HttpError } from '../lib/errors.js'
import { authenticate } from '../services/auth.js'

function bearer(req: Request) {
  const header = req.get('authorization') || ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  return match?.[1]
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    req.user = await authenticate(bearer(req))
    next()
  } catch (error) {
    next(error)
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'Please sign in.'))
    if (!roles.includes(req.user.role)) return next(new HttpError(403, 'You do not have permission to do that.'))
    next()
  }
}

export function requireWrite(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(new HttpError(401, 'Please sign in.'))
  if (req.user.role === 'VIEWER') return next(new HttpError(403, 'You do not have permission to do that.'))
  next()
}
