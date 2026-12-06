import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { prisma } from '../src/lib/prisma.js'
import { hashPassword } from '../src/services/auth.js'

const app = createApp()
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<<>>\n%%EOF\n')

async function resetDatabase() {
  await prisma.screeningAnswer.deleteMany()
  await prisma.candidateNote.deleteMany()
  await prisma.applicationStatusHistory.deleteMany()
  await prisma.consentRecord.deleteMany()
  await prisma.resume.deleteMany()
  await prisma.application.deleteMany()
  await prisma.candidate.deleteMany()
  await prisma.screeningQuestion.deleteMany()
  await prisma.job.deleteMany()
  await prisma.auditLog.deleteMany()
  await prisma.session.deleteMany()
  await prisma.passwordResetToken.deleteMany()
  await prisma.user.deleteMany()
  await prisma.recruitmentSource.deleteMany()
  await prisma.department.deleteMany()
  await prisma.systemSetting.deleteMany()
  await prisma.recruitmentSource.createMany({
    data: [
      { key: 'website', label: 'Website' },
      { key: 'linkedin', label: 'LinkedIn' },
    ],
  })
  await prisma.systemSetting.create({
    data: { key: 'recruitmentEmail', value: { email: 'recruiting@astraloom.pro' } },
  })
}

async function createUser(role: 'SUPER_ADMIN' | 'RECRUITER' | 'VIEWER', email: string) {
  return prisma.user.create({
    data: {
      email,
      name: role,
      role,
      passwordHash: await hashPassword('local-password'),
    },
  })
}

async function tokenFor(email: string) {
  const response = await request(app).post('/api/auth/login').send({ email, password: 'local-password' })
  expect(response.status).toBe(200)
  return response.body.data.token as string
}

function applyFields(extra: Record<string, string> = {}) {
  return {
    name: 'Ada Lovelace',
    country: 'Philippines',
    workAuthorization: 'Authorized to work as a remote contractor',
    email: 'ada@example.com',
    phone: '+63 900 000 0000',
    languages: 'English, Tagalog',
    consent: 'true',
    source: 'linkedin',
    ...extra,
  }
}

describe('recruitment API', () => {
  beforeEach(resetDatabase)
  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('rejects a bad password and accepts a valid admin session', async () => {
    await createUser('SUPER_ADMIN', 'admin@astraloom.pro')
    const bad = await request(app).post('/api/auth/login').send({ email: 'admin@astraloom.pro', password: 'wrong-password' })
    expect(bad.status).toBe(401)

    const token = await tokenFor('admin@astraloom.pro')
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
    expect(me.body.data).toMatchObject({ email: 'admin@astraloom.pro', role: 'SUPER_ADMIN' })

    const logout = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`)
    expect(logout.status).toBe(200)
    const again = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
    expect(again.status).toBe(401)
  })

  it('lets a viewer read jobs but not publish them', async () => {
    await createUser('VIEWER', 'viewer@astraloom.pro')
    const token = await tokenFor('viewer@astraloom.pro')
    const response = await request(app)
      .post('/api/admin/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Blocked role' })
    expect(response.status).toBe(403)
  })

  it('publishes a job, accepts one resume, and rejects a duplicate or unsafe file', async () => {
    await createUser('RECRUITER', 'recruiter@astraloom.pro')
    const token = await tokenFor('recruiter@astraloom.pro')
    const created = await request(app)
      .post('/api/admin/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Platform Engineer',
        department: 'Software Engineering',
        status: 'open',
        summary: 'Build the product with the team.',
        remote: true,
      })
    expect(created.status).toBe(201)
    const job = created.body.data
    expect(job.slug).toBe('platform-engineer')
    expect(job.status).toBe('open')

    const hidden = await request(app).post('/api/admin/jobs').set('Authorization', `Bearer ${token}`).send({ title: 'Draft role', status: 'draft' })
    expect(hidden.status).toBe(201)

    const listed = await request(app).get('/api/jobs')
    expect(listed.body.data.map((item: { slug: string }) => item.slug)).toEqual(['platform-engineer'])

    const detail = await request(app).get('/api/v1/jobs/platform-engineer')
    expect(detail.status).toBe(200)
    expect(detail.body.data.id).toBe(job.id)

    const applied = await request(app)
      .post(`/api/jobs/${job.id}/apply`)
      .field(applyFields())
      .attach('resume', pdf, { filename: 'ada.pdf', contentType: 'application/pdf' })
    expect(applied.status).toBe(201)
    expect(applied.body.data.reference).toMatch(/^ATL-/)
    expect(applied.body.data.emailConfirmation.subject).toContain(applied.body.data.reference)
    expect(applied.body.data.emailConfirmation.mailto).toContain('recruiting@astraloom.pro')
    expect(applied.body.data.emailConfirmation.gmail).toContain('mail.google.com')

    const duplicate = await request(app)
      .post(`/api/jobs/${job.id}/apply`)
      .field(applyFields())
      .attach('resume', pdf, { filename: 'ada.pdf', contentType: 'application/pdf' })
    expect(duplicate.status).toBe(409)

    const malware = await request(app)
      .post(`/api/jobs/${job.id}/apply`)
      .field(applyFields({ email: 'other@example.com' }))
      .attach('resume', Buffer.from('MZ not a resume'), { filename: 'resume.pdf', contentType: 'application/pdf' })
    expect(malware.status).toBe(400)
    expect(await prisma.application.count()).toBe(1)

    const openResume = await request(app).get(`/api/admin/applications/${applied.body.data.id}/resume`)
    expect(openResume.status).toBe(401)

    const download = await request(app)
      .get(`/api/admin/applications/${applied.body.data.id}/resume`)
      .set('Authorization', `Bearer ${token}`)
    expect(download.status).toBe(200)
    expect(download.headers['content-type']).toContain('application/pdf')
    expect(download.headers['content-disposition']).toContain('ada.pdf')

    const stats = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${token}`)
    expect(stats.body.data.jobs.open).toBe(1)
    expect(stats.body.data.applications.byStatus.new).toBe(1)
    expect(stats.body.data.applications.emailPending).toBe(1)

    const updated = await request(app)
      .patch(`/api/admin/applications/${applied.body.data.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'shortlisted', emailConfirmationStatus: 'MANUALLY_VERIFIED' })
    expect(updated.body.data.status).toBe('shortlisted')
    expect(updated.body.data.emailConfirmationStatus).toBe('MANUALLY_VERIFIED')

    const detailApp = await request(app)
      .get(`/api/admin/applications/${applied.body.data.id}`)
      .set('Authorization', `Bearer ${token}`)
    expect(detailApp.body.data.history.map((row: { toStatus: string }) => row.toStatus)).toEqual(['new', 'shortlisted'])

    const removed = await request(app).delete(`/api/admin/jobs/${job.id}`).set('Authorization', `Bearer ${token}`)
    expect(removed.body.closedInstead).toBe(true)
    const gone = await request(app).get('/api/jobs/platform-engineer')
    expect(gone.status).toBe(404)
  })

  it('does not keep a honeypot submission or an expired role', async () => {
    await createUser('RECRUITER', 'recruiter@astraloom.pro')
    const token = await tokenFor('recruiter@astraloom.pro')
    const created = await request(app).post('/api/admin/jobs').set('Authorization', `Bearer ${token}`).send({
      title: 'Expired role',
      status: 'open',
      applicationDeadline: '2020-01-01',
    })
    expect(created.status).toBe(201)
    const missing = await request(app).get(`/api/jobs/${created.body.data.slug}`)
    expect(missing.status).toBe(404)
    const late = await request(app)
      .post(`/api/jobs/${created.body.data.id}/apply`)
      .field(applyFields())
      .attach('resume', pdf, { filename: 'ada.pdf', contentType: 'application/pdf' })
    expect(late.status).toBe(410)

    const honeypot = await request(app)
      .post('/api/applications')
      .field(applyFields({ website: 'https://spam.example' }))
      .attach('resume', pdf, { filename: 'ada.pdf', contentType: 'application/pdf' })
    expect(honeypot.status).toBe(201)
    expect(honeypot.body.data.reference).toBeUndefined()
    expect(await prisma.application.count()).toBe(0)
  })
})
