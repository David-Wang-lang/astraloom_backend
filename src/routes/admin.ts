import { Router } from 'express'
import type { UserRole } from '@prisma/client'
import { z } from 'zod'
import { HttpError } from '../lib/errors.js'
import { asyncHandler, parseOrThrow, sendData } from '../lib/http.js'
import { prisma } from '../lib/prisma.js'
import { requireAuth, requireRole, requireWrite } from '../middleware/auth.js'
import { assertPassword, hashPassword, presentUser } from '../services/auth.js'
import {
  dashboardStats,
  deleteApplication,
  getApplication,
  listApplications,
  resumeDownload,
  updateApplication,
} from '../services/applications.js'
import { createJob, deleteJob, duplicateJob, listAdminJobs, updateJob } from '../services/jobs.js'
import { readStoredResume } from '../services/storage.js'
import { safeDownloadName } from '../lib/text.js'
import { slugify } from '../lib/text.js'
import { getRecruitmentEmail } from '../services/applications.js'
import {
  applicationPatchSchema,
  jobPatchSchema,
  jobWriteSchema,
  listQuerySchema,
  settingsPatchSchema,
  userCreateSchema,
  userPatchSchema,
} from '../validation/schemas.js'

export const adminRouter = Router()
adminRouter.use(requireAuth)

function assignable(actor: UserRole, role: UserRole) {
  if (actor === 'SUPER_ADMIN') return
  if (actor === 'ADMIN' && (role === 'RECRUITER' || role === 'VIEWER')) return
  throw new HttpError(403, 'You cannot assign that role.')
}

adminRouter.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const query = parseOrThrow(
      z.object({ from: z.string().datetime().optional(), to: z.string().datetime().optional() }),
      req.query,
    )
    sendData(res, await dashboardStats(query))
  }),
)

adminRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const query = parseOrThrow(
      z.object({ from: z.string().datetime().optional(), to: z.string().datetime().optional() }),
      req.query,
    )
    sendData(res, await dashboardStats(query))
  }),
)

adminRouter.get(
  '/jobs',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined
    sendData(res, await listAdminJobs(status))
  }),
)

adminRouter.post(
  '/jobs',
  requireWrite,
  asyncHandler(async (req, res) => {
    sendData(res, await createJob(parseOrThrow(jobWriteSchema, req.body), req.user!.id), 201)
  }),
)

adminRouter.patch(
  '/jobs/:id',
  requireWrite,
  asyncHandler(async (req, res) => {
    const id = parseOrThrow(z.string().uuid(), req.params.id)
    sendData(res, await updateJob(id, parseOrThrow(jobPatchSchema, req.body), req.user!.id))
  }),
)

adminRouter.post(
  '/jobs/:id/duplicate',
  requireWrite,
  asyncHandler(async (req, res) => {
    const id = parseOrThrow(z.string().uuid(), req.params.id)
    sendData(res, await duplicateJob(id, req.user!.id), 201)
  }),
)

adminRouter.delete(
  '/jobs/:id',
  requireWrite,
  asyncHandler(async (req, res) => {
    const id = parseOrThrow(z.string().uuid(), req.params.id)
    const result = await deleteJob(id, req.user!.id)
    res.json({ success: true, closedInstead: result.closedInstead })
  }),
)

adminRouter.get(
  '/applications',
  asyncHandler(async (req, res) => {
    const query = parseOrThrow(listQuerySchema, req.query)
    const result = await listApplications(query)
    res.json({ success: true, ...result })
  }),
)

adminRouter.get(
  '/applications/:id',
  asyncHandler(async (req, res) => {
    sendData(res, await getApplication(parseOrThrow(z.string().uuid(), req.params.id)))
  }),
)

adminRouter.patch(
  '/applications/:id',
  requireWrite,
  asyncHandler(async (req, res) => {
    const id = parseOrThrow(z.string().uuid(), req.params.id)
    sendData(res, await updateApplication(id, parseOrThrow(applicationPatchSchema, req.body), req.user!.id))
  }),
)

adminRouter.delete(
  '/applications/:id',
  requireWrite,
  asyncHandler(async (req, res) => {
    sendData(res, await deleteApplication(parseOrThrow(z.string().uuid(), req.params.id), req.user!.id))
  }),
)

adminRouter.get(
  '/applications/:id/resume',
  asyncHandler(async (req, res) => {
    const file = await resumeDownload(parseOrThrow(z.string().uuid(), req.params.id))
    const bytes = await readStoredResume(file.storageKey)
    const name = safeDownloadName(file.fileName)
    res.setHeader('Content-Type', file.mimeType)
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`)
    res.setHeader('Cache-Control', 'private, no-store')
    res.send(bytes)
  }),
)

adminRouter.get(
  '/departments',
  asyncHandler(async (_req, res) => {
    const rows = await prisma.department.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] })
    sendData(res, rows)
  }),
)

adminRouter.post(
  '/departments',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const body = parseOrThrow(z.object({ name: z.string().trim().min(2).max(80) }), req.body)
    const slug = slugify(body.name) || 'department'
    const created = await prisma.department.create({ data: { name: body.name, slug, sortOrder: 100 } })
    sendData(res, created, 201)
  }),
)

adminRouter.patch(
  '/departments/:id',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const id = parseOrThrow(z.string().uuid(), req.params.id)
    const body = parseOrThrow(
      z.object({ name: z.string().trim().min(2).max(80).optional(), active: z.boolean().optional() }),
      req.body,
    )
    const updated = await prisma.department.update({
      where: { id },
      data: {
        ...(body.name ? { name: body.name, slug: slugify(body.name) } : {}),
        ...(body.active !== undefined ? { active: body.active } : {}),
      },
    })
    sendData(res, updated)
  }),
)

adminRouter.get(
  '/users',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  asyncHandler(async (_req, res) => {
    const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } })
    sendData(res, users.map(presentUser))
  }),
)

adminRouter.post(
  '/users',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const body = parseOrThrow(userCreateSchema, req.body)
    assignable(req.user!.role, body.role)
    assertPassword(body.password)
    const email = body.email.trim().toLowerCase()
    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) throw new HttpError(409, 'A user with that email already exists.', [{ field: 'email', message: 'A user with that email already exists.' }])
    const user = await prisma.user.create({
      data: { email, name: body.name.trim(), role: body.role, passwordHash: await hashPassword(body.password) },
    })
    await prisma.auditLog.create({
      data: { actorId: req.user!.id, action: 'USER_CREATED', entityType: 'User', entityId: user.id, metadata: { role: user.role } },
    })
    sendData(res, presentUser(user), 201)
  }),
)

adminRouter.patch(
  '/users/:id',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const id = parseOrThrow(z.string().uuid(), req.params.id)
    const body = parseOrThrow(userPatchSchema, req.body)
    const existing = await prisma.user.findUnique({ where: { id } })
    if (!existing) throw new HttpError(404, 'That user was not found.')
    if (body.role) assignable(req.user!.role, body.role)
    if (body.active === false && id === req.user!.id) throw new HttpError(400, 'You cannot deactivate your own account.')
    if (existing.role === 'SUPER_ADMIN' && body.active === false) {
      const others = await prisma.user.count({ where: { role: 'SUPER_ADMIN', active: true, NOT: { id } } })
      if (others === 0) throw new HttpError(400, 'Keep at least one active super admin.')
    }
    if (body.password) assertPassword(body.password)
    const user = await prisma.user.update({
      where: { id },
      data: {
        ...(body.name ? { name: body.name.trim() } : {}),
        ...(body.role ? { role: body.role } : {}),
        ...(body.active !== undefined ? { active: body.active } : {}),
        ...(body.password ? { passwordHash: await hashPassword(body.password) } : {}),
      },
    })
    if (body.active === false || body.password) {
      await prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } })
    }
    await prisma.auditLog.create({
      data: { actorId: req.user!.id, action: 'USER_UPDATED', entityType: 'User', entityId: id },
    })
    sendData(res, presentUser(user))
  }),
)

adminRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    sendData(res, {
      recruitmentEmail: await getRecruitmentEmail(),
      emailProvider: process.env.EMAIL_PROVIDER || 'disabled',
      emailConfigured: (process.env.EMAIL_PROVIDER || 'disabled') !== 'disabled',
    })
  }),
)

adminRouter.patch(
  '/settings',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const body = parseOrThrow(settingsPatchSchema, req.body)
    await prisma.systemSetting.upsert({
      where: { key: 'recruitmentEmail' },
      create: { key: 'recruitmentEmail', value: { email: body.recruitmentEmail } },
      update: { value: { email: body.recruitmentEmail } },
    })
    await prisma.auditLog.create({
      data: { actorId: req.user!.id, action: 'SETTINGS_UPDATED', entityType: 'SystemSetting', entityId: 'recruitmentEmail' },
    })
    sendData(res, { recruitmentEmail: body.recruitmentEmail })
  }),
)

adminRouter.get(
  '/audit-logs',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const query = parseOrThrow(z.object({ page: z.coerce.number().int().positive().default(1), limit: z.coerce.number().int().positive().max(100).default(50) }), req.query)
    const [total, rows] = await Promise.all([
      prisma.auditLog.count(),
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        include: { actor: { select: { name: true, email: true } } },
      }),
    ])
    res.json({
      success: true,
      data: rows.map((row) => ({
        id: row.id,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        metadata: row.metadata,
        ip: row.ip,
        createdAt: row.createdAt.toISOString(),
        actor: row.actor ? { name: row.actor.name, email: row.actor.email } : null,
      })),
      pagination: { page: query.page, limit: query.limit, total, pages: Math.max(1, Math.ceil(total / query.limit)) },
    })
  }),
)
