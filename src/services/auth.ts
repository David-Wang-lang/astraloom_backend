import { createHash, randomBytes, randomInt } from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import type { UserRole } from '@prisma/client'
import { bcryptRounds, env } from '../config/env.js'
import { HttpError } from '../lib/errors.js'
import { prisma } from '../lib/prisma.js'
import { normalizeEmail } from '../lib/text.js'

const SESSION_HOURS = 12

export type PublicUser = {
  id: string
  email: string
  name: string
  role: UserRole
  active: boolean
}

export function presentUser(user: PublicUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    active: user.active,
  }
}

export async function hashPassword(password: string) {
  return bcrypt.hash(password, bcryptRounds)
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export async function login(email: string, password: string, meta: { ip?: string; userAgent?: string }) {
  const normalized = normalizeEmail(email)
  const user = await prisma.user.findUnique({ where: { email: normalized } })
  const valid = user ? await bcrypt.compare(password, user.passwordHash) : false
  if (!user || !valid || !user.active) {
    await prisma.auditLog.create({
      data: {
        action: 'LOGIN_FAILED',
        entityType: 'User',
        entityId: user?.id,
        ip: meta.ip,
        metadata: { email: normalized },
      },
    })
    throw new HttpError(401, 'Invalid email or password.')
  }

  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000)
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      expiresAt,
      ip: meta.ip,
      userAgent: meta.userAgent?.slice(0, 300),
    },
  })
  const token = jwt.sign({ sub: user.id, sid: session.id, role: user.role }, env.SESSION_SECRET, {
    expiresIn: SESSION_HOURS * 60 * 60,
  })
  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: 'LOGIN',
      entityType: 'Session',
      entityId: session.id,
      ip: meta.ip,
    },
  })
  return { token, admin: presentUser(user) }
}

export async function authenticate(token: string | undefined) {
  if (!token) throw new HttpError(401, 'Please sign in.')
  let payload: { sub?: string; sid?: string }
  try {
    payload = jwt.verify(token, env.SESSION_SECRET) as { sub?: string; sid?: string }
  } catch {
    throw new HttpError(401, 'Your session has expired. Please sign in again.')
  }
  if (!payload.sub || !payload.sid) throw new HttpError(401, 'Please sign in.')
  const session = await prisma.session.findUnique({
    where: { id: payload.sid },
    include: { user: true },
  })
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now() || session.userId !== payload.sub) {
    throw new HttpError(401, 'Your session has expired. Please sign in again.')
  }
  if (!session.user.active) throw new HttpError(401, 'This account is inactive.')
  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    role: session.user.role,
    sessionId: session.id,
  }
}

export async function revokeSession(sessionId: string, actorId: string) {
  await prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  })
  await prisma.auditLog.create({
    data: { actorId, action: 'LOGOUT', entityType: 'Session', entityId: sessionId },
  })
}

export async function requestPasswordReset(email: string) {
  const user = await prisma.user.findUnique({ where: { email: normalizeEmail(email) } })
  if (!user || !user.active) return { delivered: false }
  const token = randomBytes(32).toString('base64url')
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  })
  return { delivered: env.EMAIL_PROVIDER !== 'disabled', token: env.NODE_ENV === 'test' ? token : undefined }
}

export async function resetPassword(token: string, password: string) {
  const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) } })
  if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(400, 'This reset link is invalid or has expired.')
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await hashPassword(password) } }),
    prisma.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    prisma.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ])
}

export function assertPassword(password: string) {
  if (password.length < 10 || password.length > 200) {
    throw new HttpError(400, 'Password must be between 10 and 200 characters.', [
      { field: 'password', message: 'Password must be between 10 and 200 characters.' },
    ])
  }
}

export function makeReference() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 4; i += 1) code += alphabet[randomInt(alphabet.length)]
  const now = new Date()
  const y = String(now.getUTCFullYear()).slice(2)
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  return `ATL-${y}${m}${d}-${code}`
}
