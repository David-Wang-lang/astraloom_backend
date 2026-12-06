import type { ApplicationStatus, EmailConfirmationStatus, Prisma } from '@prisma/client'
import { env } from '../config/env.js'
import { APPLICATION_STATUS_TO_API, APPLICATION_STATUS_TO_DB, JOB_STATUS_TO_API } from '../lib/enums.js'
import { HttpError } from '../lib/errors.js'
import { prisma } from '../lib/prisma.js'
import { normalizeEmail, parseLanguages, safeDownloadName, splitName } from '../lib/text.js'
import type { applicationFieldsSchema, applicationPatchSchema } from '../validation/schemas.js'
import type { z } from 'zod'
import { makeReference } from './auth.js'
import { confirmationMessage } from './confirmationEmail.js'
import { isAcceptingApplications } from './jobs.js'
import { storeResume, removeStoredResume } from './storage.js'
import type { File as UploadedFile } from 'multer'

type ApplicationInput = z.infer<typeof applicationFieldsSchema>
type ApplicationPatch = z.infer<typeof applicationPatchSchema>

const applicationInclude = {
  candidate: true,
  job: { select: { id: true, title: true, departmentName: true, slug: true } },
  source: true,
  resume: true,
} satisfies Prisma.ApplicationInclude

type ApplicationRecord = Prisma.ApplicationGetPayload<{ include: typeof applicationInclude }>

export function presentApplication(application: ApplicationRecord, history?: { fromStatus: ApplicationStatus | null; toStatus: ApplicationStatus; note: string; createdAt: Date; changedBy: { name: string; email: string } | null }[]) {
  return {
    id: application.id,
    _id: application.id,
    reference: application.reference,
    name: application.candidate.name,
    email: application.candidate.email,
    phone: application.candidate.phone,
    whatsapp: application.candidate.whatsapp,
    telegram: application.candidate.telegram,
    country: application.candidate.country,
    workAuthorization: application.candidate.workAuthorization,
    languages: application.candidate.languages,
    contactInfo: application.candidate.contactInfo,
    notes: application.notes,
    status: APPLICATION_STATUS_TO_API[application.status],
    emailConfirmationStatus: application.emailConfirmationStatus,
    emailConfirmedAt: application.emailConfirmedAt?.toISOString() ?? null,
    jobTitle: application.job?.title || 'Open application',
    jobId: application.jobId,
    jobSlug: application.job?.slug ?? null,
    source: application.source?.key || 'website',
    createdAt: application.createdAt.toISOString(),
    updatedAt: application.updatedAt.toISOString(),
    resume: application.resume
      ? {
          originalName: application.resume.originalName,
          size: application.resume.sizeBytes,
          mimeType: application.resume.mimeType,
        }
      : null,
    ...(history
      ? {
          history: history.map((row) => ({
            fromStatus: row.fromStatus ? APPLICATION_STATUS_TO_API[row.fromStatus] : null,
            toStatus: APPLICATION_STATUS_TO_API[row.toStatus],
            note: row.note,
            changedAt: row.createdAt.toISOString(),
            changedBy: row.changedBy ? row.changedBy.name || row.changedBy.email : null,
          })),
        }
      : {}),
  }
}

export async function getRecruitmentEmail() {
  const row = await prisma.systemSetting.findUnique({ where: { key: 'recruitmentEmail' } })
  if (row?.value && typeof row.value === 'object' && row.value !== null && 'email' in row.value) {
    const email = String((row.value as { email: unknown }).email)
    if (email.includes('@')) return email
  }
  return env.RECRUITMENT_EMAIL
}

async function receiptFor(application: ApplicationRecord) {
  const recruitmentEmail = await getRecruitmentEmail()
  const jobTitle = application.job?.title || 'Open application'
  return {
    id: application.id,
    reference: application.reference,
    candidateName: application.candidate.name,
    jobTitle,
    submittedAt: application.createdAt.toISOString(),
    emailConfirmation: confirmationMessage({
      recruitmentEmail,
      reference: application.reference,
      jobTitle,
      candidateName: application.candidate.name,
    }),
  }
}

function parseAnswers(raw: string) {
  if (!raw.trim()) return {} as Record<string, string>
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpError(400, 'Screening answers must be an object.')
    }
    const answers: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed)) answers[key] = String(value ?? '').slice(0, 2000)
    return answers
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'Screening answers could not be read.')
  }
}

export async function submitApplication(
  input: ApplicationInput,
  file: UploadedFile | undefined,
  meta: { ip?: string; userAgent?: string; jobId?: string },
) {
  if (input.website.trim()) return { accepted: true as const }

  const emailNormalized = normalizeEmail(input.email)
  const idempotencyKey = input.idempotencyKey || undefined
  if (idempotencyKey) {
    const existing = await prisma.application.findUnique({ where: { idempotencyKey }, include: applicationInclude })
    if (existing) return receiptFor(existing)
  }
  if (!file) throw new HttpError(400, 'Please upload your resume.', [{ field: 'resume', message: 'Please upload your resume.' }])

  const stored = await storeResume(file.buffer)
  try {
    const application = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${emailNormalized}))`
      if (idempotencyKey) {
        const again = await tx.application.findUnique({ where: { idempotencyKey } })
        if (again) return again.id
      }

      const job = meta.jobId ? await tx.job.findUnique({ where: { id: meta.jobId } }) : null
      if (meta.jobId && (!job || !isAcceptingApplications(job))) {
        throw new HttpError(job ? 410 : 404, job ? 'This role is no longer accepting applications.' : 'That role is not open.')
      }

      const names = splitName(input.name)
      const candidate = await tx.candidate.upsert({
        where: { emailNormalized },
        create: {
          email: input.email.trim(),
          emailNormalized,
          name: input.name.trim(),
          firstName: names.firstName,
          lastName: names.lastName,
          phone: input.phone.trim(),
          country: input.country.trim(),
          whatsapp: input.whatsapp.trim(),
          telegram: input.telegram.trim(),
          contactInfo: input.contactInfo.trim(),
          languages: parseLanguages(input.languages),
          languageText: parseLanguages(input.languages).join(' '),
          workAuthorization: input.workAuthorization,
        },
        update: {
          email: input.email.trim(),
          name: input.name.trim(),
          firstName: names.firstName,
          lastName: names.lastName,
          phone: input.phone.trim(),
          country: input.country.trim(),
          whatsapp: input.whatsapp.trim(),
          telegram: input.telegram.trim(),
          contactInfo: input.contactInfo.trim(),
          languages: parseLanguages(input.languages),
          languageText: parseLanguages(input.languages).join(' '),
          workAuthorization: input.workAuthorization,
        },
      })

      const duplicate = await tx.application.findFirst({
        where: {
          candidateId: candidate.id,
          jobId: job?.id ?? null,
          status: { notIn: ['REJECTED', 'WITHDRAWN'] },
        },
      })
      if (duplicate) {
        throw new HttpError(
          409,
          job ? 'You have already applied for this role.' : 'You already have an open application on file.',
        )
      }

      const questions = job ? await tx.screeningQuestion.findMany({ where: { jobId: job.id }, orderBy: { sortOrder: 'asc' } }) : []
      const answers = parseAnswers(input.screeningAnswers)
      for (const question of questions) {
        if (question.required && !answers[question.id]?.trim()) {
          throw new HttpError(400, 'Please answer all required questions.', [
            { field: 'screeningAnswers', message: `Please answer: ${question.prompt}` },
          ])
        }
      }

      const source = await tx.recruitmentSource.findUnique({ where: { key: input.source || 'website' } })
      let reference = makeReference()
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const clash = await tx.application.findUnique({ where: { reference } })
        if (!clash) break
        reference = makeReference()
      }

      const created = await tx.application.create({
        data: {
          reference,
          candidateId: candidate.id,
          jobId: job?.id,
          sourceId: source?.id,
          idempotencyKey,
          ip: meta.ip,
          userAgent: meta.userAgent?.slice(0, 300),
          resume: {
            create: {
              candidateId: candidate.id,
              originalName: safeDownloadName(file.originalname || `resume${stored.storageKey.slice(-5)}`),
              storageKey: stored.storageKey,
              mimeType: stored.mimeType,
              sizeBytes: stored.sizeBytes,
              sha256: stored.sha256,
            },
          },
          answers: {
            create: questions
              .filter((question) => answers[question.id]?.trim())
              .map((question) => ({ questionId: question.id, value: answers[question.id].trim() })),
          },
          history: { create: { toStatus: 'NEW', note: 'Application submitted' } },
          consent: {
            create: {
              candidateId: candidate.id,
              policyVersion: env.PRIVACY_POLICY_VERSION,
              ip: meta.ip,
              userAgent: meta.userAgent?.slice(0, 300),
            },
          },
        },
      })
      await tx.auditLog.create({
        data: {
          action: 'APPLICATION_SUBMITTED',
          entityType: 'Application',
          entityId: created.id,
          ip: meta.ip,
          metadata: { reference, jobId: job?.id ?? null },
        },
      })
      return created.id
    })

    const saved = await prisma.application.findUniqueOrThrow({ where: { id: application }, include: applicationInclude })
    if (saved.resume?.storageKey !== stored.storageKey) await removeStoredResume(stored.storageKey)
    return receiptFor(saved)
  } catch (error) {
    await removeStoredResume(stored.storageKey)
    throw error
  }
}

export async function listApplications(query: {
  q?: string
  job?: string
  status?: string
  emailConfirmation?: EmailConfirmationStatus
  page: number
  limit: number
  from?: string
  to?: string
}) {
  const where: Prisma.ApplicationWhereInput = {
    ...(query.status && query.status in APPLICATION_STATUS_TO_DB ? { status: APPLICATION_STATUS_TO_DB[query.status] } : {}),
    ...(query.emailConfirmation ? { emailConfirmationStatus: query.emailConfirmation } : {}),
    ...(query.job === 'open' ? { jobId: null } : {}),
    ...(query.job && query.job !== 'open' ? { jobId: query.job } : {}),
    ...(query.from || query.to
      ? { createdAt: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lte: new Date(query.to) } : {}) } }
      : {}),
    ...(query.q
      ? {
          OR: [
            { reference: { contains: query.q, mode: 'insensitive' } },
            { candidate: { name: { contains: query.q, mode: 'insensitive' } } },
            { candidate: { email: { contains: query.q, mode: 'insensitive' } } },
            { candidate: { country: { contains: query.q, mode: 'insensitive' } } },
            { candidate: { languageText: { contains: query.q, mode: 'insensitive' } } },
            { job: { title: { contains: query.q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  }
  const [total, rows] = await Promise.all([
    prisma.application.count({ where }),
    prisma.application.findMany({
      where,
      include: applicationInclude,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ])
  return {
    data: rows.map((row) => presentApplication(row)),
    pagination: { page: query.page, limit: query.limit, total, pages: Math.max(1, Math.ceil(total / query.limit)) },
  }
}

export async function getApplication(id: string) {
  const application = await prisma.application.findUnique({
    where: { id },
    include: {
      ...applicationInclude,
      history: { orderBy: { createdAt: 'asc' }, include: { changedBy: { select: { name: true, email: true } } } },
    },
  })
  if (!application) throw new HttpError(404, 'That application was not found.')
  const { history, ...rest } = application
  return presentApplication(rest, history)
}

export async function updateApplication(id: string, input: ApplicationPatch, actorId: string) {
  const existing = await prisma.application.findUnique({ where: { id }, include: applicationInclude })
  if (!existing) throw new HttpError(404, 'That application was not found.')
  const nextStatus = input.status ? APPLICATION_STATUS_TO_DB[input.status] : undefined
  const confirmation = input.emailConfirmationStatus
  const updated = await prisma.application.update({
    where: { id },
    data: {
      ...(nextStatus ? { status: nextStatus } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(confirmation
        ? {
            emailConfirmationStatus: confirmation,
            emailConfirmedAt: confirmation === 'NOT_RECEIVED' ? null : existing.emailConfirmedAt ?? new Date(),
          }
        : {}),
      ...(nextStatus && nextStatus !== existing.status
        ? { history: { create: { fromStatus: existing.status, toStatus: nextStatus, changedById: actorId } } }
        : {}),
      ...(input.notes !== undefined && input.notes !== existing.notes
        ? { noteLog: { create: { body: input.notes, authorId: actorId } } }
        : {}),
    },
    include: applicationInclude,
  })
  await prisma.auditLog.create({
    data: {
      actorId,
      action: 'APPLICATION_UPDATED',
      entityType: 'Application',
      entityId: id,
      metadata: {
        status: nextStatus && nextStatus !== existing.status ? { from: existing.status, to: nextStatus } : undefined,
        emailConfirmationStatus: confirmation,
      },
    },
  })
  return presentApplication(updated)
}

export async function deleteApplication(id: string, actorId: string) {
  const existing = await prisma.application.findUnique({ where: { id }, include: { resume: true, candidate: true } })
  if (!existing) throw new HttpError(404, 'That application was not found.')
  await removeStoredResume(existing.resume?.storageKey)
  await prisma.application.delete({ where: { id } })
  const remaining = await prisma.application.count({ where: { candidateId: existing.candidateId } })
  if (remaining === 0) await prisma.candidate.delete({ where: { id: existing.candidateId } })
  await prisma.auditLog.create({
    data: { actorId, action: 'APPLICATION_DELETED', entityType: 'Application', entityId: id, metadata: { reference: existing.reference } },
  })
  return { id }
}

export async function resumeDownload(id: string) {
  const application = await prisma.application.findUnique({ where: { id }, include: { resume: true } })
  if (!application?.resume) throw new HttpError(404, 'No resume is attached to this application.')
  return {
    storageKey: application.resume.storageKey,
    fileName: application.resume.originalName,
    mimeType: application.resume.mimeType,
  }
}

export async function dashboardStats(range?: { from?: string; to?: string }) {
  const createdAt =
    range?.from || range?.to
      ? { ...(range.from ? { gte: new Date(range.from) } : {}), ...(range.to ? { lte: new Date(range.to) } : {}) }
      : undefined
  const where: Prisma.ApplicationWhereInput = createdAt ? { createdAt } : {}
  const startOfToday = new Date()
  startOfToday.setUTCHours(0, 0, 0, 0)
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)

  const [jobGroups, total, today, lastWeek, statusGroups, emailGroups, byJob, bySource] = await Promise.all([
    prisma.job.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.application.count({ where }),
    prisma.application.count({ where: { createdAt: { gte: startOfToday } } }),
    prisma.application.count({ where: { createdAt: { gte: weekAgo } } }),
    prisma.application.groupBy({ by: ['status'], where, _count: { _all: true } }),
    prisma.application.groupBy({ by: ['emailConfirmationStatus'], where, _count: { _all: true } }),
    prisma.application.groupBy({ by: ['jobId'], where, _count: { _all: true } }),
    prisma.application.groupBy({ by: ['sourceId'], where, _count: { _all: true } }),
  ])

  const jobs = { open: 0, draft: 0, closed: 0, archived: 0, total: 0 }
  for (const row of jobGroups) {
    const key = JOB_STATUS_TO_API[row.status] as 'open' | 'draft' | 'closed' | 'archived'
    jobs[key] = row._count._all
    jobs.total += row._count._all
  }
  const byStatus = { new: 0, reviewing: 0, shortlisted: 0, interview: 0, rejected: 0, hired: 0, withdrawn: 0 }
  for (const row of statusGroups) {
    byStatus[APPLICATION_STATUS_TO_API[row.status] as keyof typeof byStatus] = row._count._all
  }
  let emailConfirmed = 0
  let emailPending = 0
  for (const row of emailGroups) {
    if (row.emailConfirmationStatus === 'NOT_RECEIVED') emailPending += row._count._all
    else emailConfirmed += row._count._all
  }

  const jobIds = byJob.map((row) => row.jobId).filter((id): id is string => Boolean(id))
  const sourceIds = bySource.map((row) => row.sourceId).filter((id): id is string => Boolean(id))
  const [jobRows, sourceRows] = await Promise.all([
    jobIds.length ? prisma.job.findMany({ where: { id: { in: jobIds } }, select: { id: true, departmentName: true, title: true } }) : [],
    sourceIds.length ? prisma.recruitmentSource.findMany({ where: { id: { in: sourceIds } } }) : [],
  ])
  const departmentCounts = new Map<string, number>()
  for (const row of byJob) {
    const name = jobRows.find((job) => job.id === row.jobId)?.departmentName || 'Open application'
    departmentCounts.set(name || 'Unassigned', (departmentCounts.get(name || 'Unassigned') || 0) + row._count._all)
  }
  const sourceCounts = bySource.map((row) => ({
    source: sourceRows.find((source) => source.id === row.sourceId)?.key || 'unknown',
    count: row._count._all,
  }))

  return {
    jobs,
    applications: {
      total,
      today,
      lastWeek,
      byStatus,
      emailConfirmed,
      emailPending,
      byDepartment: [...departmentCounts.entries()].map(([department, count]) => ({ department, count })),
      bySource: sourceCounts,
      hired: byStatus.hired,
      conversionRate: total ? Number((byStatus.hired / total).toFixed(4)) : 0,
    },
  }
}
