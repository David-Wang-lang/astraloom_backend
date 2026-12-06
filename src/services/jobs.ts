import type { Job, Prisma, ScreeningQuestion } from '@prisma/client'
import { HttpError } from '../lib/errors.js'
import { EMPLOYMENT_TO_API, EMPLOYMENT_TO_DB, JOB_STATUS_TO_API, JOB_STATUS_TO_DB } from '../lib/enums.js'
import { prisma } from '../lib/prisma.js'
import { slugify } from '../lib/text.js'
import type { jobPatchSchema, jobWriteSchema } from '../validation/schemas.js'
import type { z } from 'zod'

export type JobWrite = z.infer<typeof jobWriteSchema>
export type JobPatch = z.infer<typeof jobPatchSchema>

const jobInclude = {
  questions: { orderBy: { sortOrder: 'asc' as const } },
  _count: { select: { applications: true } },
} satisfies Prisma.JobInclude

type JobRecord = Job & { questions?: ScreeningQuestion[]; _count?: { applications: number } }

function deadlineValue(value: JobWrite['applicationDeadline']) {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  const date = new Date(value.length === 10 ? `${value}T23:59:59.999Z` : value)
  if (Number.isNaN(date.getTime())) throw new HttpError(400, 'Enter a valid application deadline.')
  return date
}

export function isAcceptingApplications(job: Pick<Job, 'status' | 'applicationDeadline'>, now = new Date()) {
  if (job.status !== 'PUBLISHED') return false
  if (job.applicationDeadline && job.applicationDeadline.getTime() < now.getTime()) return false
  return true
}

export function presentJob(job: JobRecord, scope: 'public' | 'admin') {
  const base = {
    id: job.id,
    _id: job.id,
    title: job.title,
    slug: job.slug,
    department: job.departmentName,
    location: job.location,
    employmentType: EMPLOYMENT_TO_API[job.employmentType],
    remote: job.remote,
    tags: job.tags,
    summary: job.summary,
    description: job.description,
    responsibilities: job.responsibilities,
    requirements: job.requirements,
    preferredQualifications: job.preferredQualifications,
    experienceLevel: job.experienceLevel,
    salaryRange: job.salaryRange,
    applicationDeadline: job.applicationDeadline?.toISOString() ?? null,
    publishedAt: job.publishedAt?.toISOString() ?? null,
    createdAt: job.createdAt.toISOString(),
    screeningQuestions: (job.questions || []).map((question) => ({
      id: question.id,
      prompt: question.prompt,
      required: question.required,
    })),
  }
  if (scope === 'public') return base
  return {
    ...base,
    status: JOB_STATUS_TO_API[job.status],
    applicationCount: job._count?.applications ?? 0,
    updatedAt: job.updatedAt.toISOString(),
    closedAt: job.closedAt?.toISOString() ?? null,
  }
}

async function uniqueSlug(base: string, ignoreId?: string) {
  const root = base || 'role'
  let slug = root
  let n = 2
  while (await prisma.job.findFirst({ where: { slug, ...(ignoreId ? { NOT: { id: ignoreId } } : {}) } })) {
    slug = `${root}-${n}`
    n += 1
    if (n > 50) throw new HttpError(409, 'Could not create a unique URL for this job.')
  }
  return slug
}

async function linkDepartment(name: string) {
  const trimmed = name.trim()
  if (!trimmed) return { departmentId: null as string | null, departmentName: '' }
  const slug = slugify(trimmed) || 'department'
  const existing = await prisma.department.findFirst({
    where: { OR: [{ name: { equals: trimmed, mode: 'insensitive' } }, { slug }] },
  })
  if (existing) return { departmentId: existing.id, departmentName: existing.name }
  let nextSlug = slug
  let n = 2
  while (await prisma.department.findUnique({ where: { slug: nextSlug } })) {
    nextSlug = `${slug}-${n}`
    n += 1
  }
  const created = await prisma.department.create({
    data: { name: trimmed, slug: nextSlug, sortOrder: 100 },
  })
  return { departmentId: created.id, departmentName: created.name }
}

function jobData(input: JobWrite, department: { departmentId: string | null; departmentName: string }, slug: string) {
  const status = JOB_STATUS_TO_DB[input.status || 'draft']
  const deadline = deadlineValue(input.applicationDeadline)
  return {
    title: input.title,
    slug,
    departmentId: department.departmentId,
    departmentName: department.departmentName,
    location: input.location?.trim() || 'Remote',
    employmentType: EMPLOYMENT_TO_DB[input.employmentType || 'full-time'],
    remote: input.remote ?? true,
    status,
    salaryRange: input.salaryRange || '',
    tags: input.tags || [],
    summary: input.summary || '',
    description: input.description || '',
    responsibilities: input.responsibilities || [],
    requirements: input.requirements || [],
    preferredQualifications: input.preferredQualifications || [],
    experienceLevel: input.experienceLevel || '',
    ...(deadline !== undefined ? { applicationDeadline: deadline } : {}),
    ...(status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
    closedAt: status === 'CLOSED' ? new Date() : null,
  }
}

async function replaceQuestions(jobId: string, questions: { prompt: string; required?: boolean }[]) {
  await prisma.screeningQuestion.deleteMany({ where: { jobId } })
  if (questions.length === 0) return
  await prisma.screeningQuestion.createMany({
    data: questions.map((question, index) => ({
      jobId,
      prompt: question.prompt,
      required: question.required ?? false,
      sortOrder: index,
    })),
  })
}

export async function listPublicJobs(query: {
  q?: string
  department?: string
  employmentType?: string
  location?: string
  remote?: 'true' | 'false'
}) {
  const now = new Date()
  const jobs = await prisma.job.findMany({
    where: {
      status: 'PUBLISHED',
      OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }],
      ...(query.department ? { departmentName: { equals: query.department, mode: 'insensitive' } } : {}),
      ...(query.employmentType && query.employmentType in EMPLOYMENT_TO_DB
        ? { employmentType: EMPLOYMENT_TO_DB[query.employmentType] }
        : {}),
      ...(query.location ? { location: { contains: query.location, mode: 'insensitive' } } : {}),
      ...(query.remote ? { remote: query.remote === 'true' } : {}),
      ...(query.q
        ? {
            AND: [
              {
                OR: [
                  { title: { contains: query.q, mode: 'insensitive' } },
                  { summary: { contains: query.q, mode: 'insensitive' } },
                  { departmentName: { contains: query.q, mode: 'insensitive' } },
                  { location: { contains: query.q, mode: 'insensitive' } },
                ],
              },
            ],
          }
        : {}),
    },
    include: { questions: { orderBy: { sortOrder: 'asc' } } },
    orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
  })
  return jobs.map((job) => presentJob(job, 'public'))
}

export async function getPublicJob(slug: string) {
  const job = await prisma.job.findUnique({ where: { slug }, include: { questions: { orderBy: { sortOrder: 'asc' } } } })
  if (!job || !isAcceptingApplications(job)) throw new HttpError(404, 'That role is not open.')
  return presentJob(job, 'public')
}

export async function listAdminJobs(status?: string) {
  const jobs = await prisma.job.findMany({
    where: status && status in JOB_STATUS_TO_DB ? { status: JOB_STATUS_TO_DB[status] } : {},
    include: jobInclude,
    orderBy: { updatedAt: 'desc' },
  })
  return jobs.map((job) => presentJob(job, 'admin'))
}

export async function createJob(input: JobWrite, actorId: string) {
  const department = await linkDepartment(input.department || '')
  const slug = input.slug ? input.slug : await uniqueSlug(slugify(input.title))
  if (input.slug && (await prisma.job.findUnique({ where: { slug: input.slug } }))) {
    throw new HttpError(409, 'That URL slug is already used.', [{ field: 'slug', message: 'That URL slug is already used.' }])
  }
  const created = await prisma.job.create({ data: jobData(input, department, slug), include: jobInclude })
  if (input.screeningQuestions) await replaceQuestions(created.id, input.screeningQuestions)
  await prisma.auditLog.create({
    data: { actorId, action: 'JOB_CREATED', entityType: 'Job', entityId: created.id, metadata: { slug } },
  })
  const fresh = await prisma.job.findUniqueOrThrow({ where: { id: created.id }, include: jobInclude })
  return presentJob(fresh, 'admin')
}

export async function updateJob(id: string, input: JobPatch, actorId: string) {
  const existing = await prisma.job.findUnique({ where: { id } })
  if (!existing) throw new HttpError(404, 'That job was not found.')
  const department =
    input.department !== undefined ? await linkDepartment(input.department) : { departmentId: existing.departmentId, departmentName: existing.departmentName }
  let slug = existing.slug
  if (input.slug) {
    const clash = await prisma.job.findFirst({ where: { slug: input.slug, NOT: { id } } })
    if (clash) throw new HttpError(409, 'That URL slug is already used.', [{ field: 'slug', message: 'That URL slug is already used.' }])
    slug = input.slug
  }
  const merged: JobWrite = {
    title: input.title ?? existing.title,
    slug,
    department: department.departmentName,
    location: input.location ?? existing.location,
    employmentType: input.employmentType ?? EMPLOYMENT_TO_API[existing.employmentType],
    remote: input.remote ?? existing.remote,
    status: input.status ?? JOB_STATUS_TO_API[existing.status],
    salaryRange: input.salaryRange ?? existing.salaryRange,
    tags: input.tags ?? existing.tags,
    summary: input.summary ?? existing.summary,
    description: input.description ?? existing.description,
    responsibilities: input.responsibilities ?? existing.responsibilities,
    requirements: input.requirements ?? existing.requirements,
    preferredQualifications: input.preferredQualifications ?? existing.preferredQualifications,
    experienceLevel: input.experienceLevel ?? existing.experienceLevel,
    applicationDeadline:
      input.applicationDeadline !== undefined ? input.applicationDeadline : existing.applicationDeadline?.toISOString() ?? null,
  }
  const data = jobData(merged, department, slug)
  if (data.status === 'PUBLISHED' && existing.publishedAt) data.publishedAt = existing.publishedAt
  await prisma.job.update({ where: { id }, data })
  if (input.screeningQuestions) await replaceQuestions(id, input.screeningQuestions)
  await prisma.auditLog.create({
    data: { actorId, action: 'JOB_UPDATED', entityType: 'Job', entityId: id },
  })
  const fresh = await prisma.job.findUniqueOrThrow({ where: { id }, include: jobInclude })
  return presentJob(fresh, 'admin')
}

export async function deleteJob(id: string, actorId: string) {
  const existing = await prisma.job.findUnique({ where: { id }, include: { _count: { select: { applications: true } } } })
  if (!existing) throw new HttpError(404, 'That job was not found.')
  if (existing._count.applications > 0) {
    await prisma.job.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date() } })
    await prisma.auditLog.create({
      data: { actorId, action: 'JOB_CLOSED', entityType: 'Job', entityId: id, metadata: { reason: 'has applications' } },
    })
    return { closedInstead: true }
  }
  await prisma.job.delete({ where: { id } })
  await prisma.auditLog.create({ data: { actorId, action: 'JOB_DELETED', entityType: 'Job', entityId: id } })
  return { closedInstead: false }
}

export async function duplicateJob(id: string, actorId: string) {
  const existing = await prisma.job.findUnique({ where: { id }, include: { questions: { orderBy: { sortOrder: 'asc' } } } })
  if (!existing) throw new HttpError(404, 'That job was not found.')
  const slug = await uniqueSlug(slugify(`${existing.title} copy`))
  const created = await prisma.job.create({
    data: {
      title: `${existing.title} (copy)`,
      slug,
      departmentId: existing.departmentId,
      departmentName: existing.departmentName,
      location: existing.location,
      employmentType: existing.employmentType,
      remote: existing.remote,
      status: 'DRAFT',
      salaryRange: existing.salaryRange,
      tags: existing.tags,
      summary: existing.summary,
      description: existing.description,
      responsibilities: existing.responsibilities,
      requirements: existing.requirements,
      preferredQualifications: existing.preferredQualifications,
      experienceLevel: existing.experienceLevel,
      applicationDeadline: existing.applicationDeadline,
      questions: {
        create: existing.questions.map((question) => ({
          prompt: question.prompt,
          required: question.required,
          sortOrder: question.sortOrder,
        })),
      },
    },
    include: jobInclude,
  })
  await prisma.auditLog.create({
    data: { actorId, action: 'JOB_DUPLICATED', entityType: 'Job', entityId: created.id, metadata: { from: id } },
  })
  return presentJob(created, 'admin')
}
