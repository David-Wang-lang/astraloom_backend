import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { env } from '../config/env.js'
import { asyncHandler, parseOrThrow, sendData } from '../lib/http.js'
import { prisma } from '../lib/prisma.js'
import { requireAuth } from '../middleware/auth.js'
import { login, presentUser, requestPasswordReset, resetPassword, revokeSession } from '../services/auth.js'
import { forgotSchema, loginSchema, resetSchema } from '../validation/schemas.js'

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many sign-in attempts. Please wait and try again.' },
})

export const authRouter = Router()

authRouter.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const body = parseOrThrow(loginSchema, req.body)
    const result = await login(body.email, body.password, { ip: req.ip, userAgent: req.get('user-agent') || undefined })
    sendData(res, result)
  }),
)

authRouter.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    await revokeSession(req.user!.sessionId, req.user!.id)
    sendData(res, { ok: true })
  }),
)

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } })
    sendData(res, presentUser(user))
  }),
)

authRouter.post(
  '/forgot-password',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const body = parseOrThrow(forgotSchema, req.body)
    await requestPasswordReset(body.email)
    sendData(res, {
      ok: true,
      emailConfigured: env.EMAIL_PROVIDER !== 'disabled',
      message:
        env.EMAIL_PROVIDER === 'disabled'
          ? 'Password reset is saved, but email delivery is not configured. Ask a super admin to set a new password.'
          : 'If that account exists, a reset link will be sent.',
    })
  }),
)

authRouter.post(
  '/reset-password',
  asyncHandler(async (req, res) => {
    const body = parseOrThrow(resetSchema, req.body)
    await resetPassword(body.token, body.password)
    sendData(res, { ok: true })
  }),
)
