import { Router, type Request, type Response, type NextFunction } from 'express'
import rateLimit from 'express-rate-limit'
import multer, { memoryStorage, MulterError } from 'multer'
import { z } from 'zod'
import { env, maxUploadBytes } from '../config/env.js'
import { HttpError } from '../lib/errors.js'
import { asyncHandler, parseOrThrow, sendData } from '../lib/http.js'
import { prisma } from '../lib/prisma.js'
import { getPublicJob, listPublicJobs } from '../services/jobs.js'
import { submitApplication } from '../services/applications.js'
import { applicationFieldsSchema } from '../validation/schemas.js'

const upload = multer({
  storage: memoryStorage(),
  limits: { fileSize: maxUploadBytes, files: 1 },
})

const applyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many applications from this network. Please try again later.' },
})

function withResume(req: Request, res: Response, next: NextFunction) {
  upload.single('resume')(req, res, (error: unknown) => {
    if (error instanceof MulterError && error.code === 'LIMIT_FILE_SIZE') {
      next(new HttpError(413, `Resume must be ${env.MAX_UPLOAD_SIZE_MB} MB or smaller.`))
      return
    }
    if (error) {
      next(new HttpError(400, 'Could not read the uploaded resume.'))
      return
    }
    next()
  })
}

async function acceptApplication(req: Request, jobId?: string) {
  const input = parseOrThrow(applicationFieldsSchema, req.body)
  return submitApplication(input, req.file, {
    ip: req.ip,
    userAgent: req.get('user-agent') || undefined,
    jobId,
  })
}

export const publicRouter = Router()

publicRouter.get(
  '/departments',
  asyncHandler(async (_req, res) => {
    const rows = await prisma.department.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    })
    sendData(
      res,
      rows.map((row) => ({ id: row.id, name: row.name, slug: row.slug })),
    )
  }),
)

publicRouter.get(
  '/jobs',
  asyncHandler(async (req, res) => {
    const query = parseOrThrow(
      z.object({
        q: z.string().trim().max(120).optional(),
        department: z.string().trim().max(80).optional(),
        employmentType: z.string().optional(),
        location: z.string().trim().max(120).optional(),
        remote: z.enum(['true', 'false']).optional(),
      }),
      req.query,
    )
    sendData(res, await listPublicJobs(query))
  }),
)

publicRouter.get(
  '/jobs/:slug',
  asyncHandler(async (req, res) => {
    const slug = parseOrThrow(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), req.params.slug)
    sendData(res, await getPublicJob(slug))
  }),
)

publicRouter.post(
  '/jobs/:id/apply',
  applyLimiter,
  withResume,
  asyncHandler(async (req, res) => {
    const id = parseOrThrow(z.string().uuid(), req.params.id)
    sendData(res, await acceptApplication(req, id), 201)
  }),
)

publicRouter.post(
  '/applications',
  applyLimiter,
  withResume,
  asyncHandler(async (req, res) => {
    sendData(res, await acceptApplication(req), 201)
  }),
)

publicRouter.post(
  '/talent-network',
  applyLimiter,
  withResume,
  asyncHandler(async (req, res) => {
    sendData(res, await acceptApplication(req), 201)
  }),
)
