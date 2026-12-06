import { prisma } from '../src/lib/prisma.js'
import { removeStoredResume } from '../src/services/storage.js'

const months = Number(process.env.RETENTION_MONTHS || 12)
const applyDelete = process.argv.includes('--delete')
const cutoff = new Date()
cutoff.setUTCMonth(cutoff.getUTCMonth() - months)

const rows = await prisma.application.findMany({
  where: { createdAt: { lt: cutoff } },
  include: { resume: true, candidate: true },
  orderBy: { createdAt: 'asc' },
})

console.log(`${rows.length} application(s) are older than ${months} months.`)
for (const row of rows) {
  console.log(`${row.reference}  ${row.candidate.email}  ${row.createdAt.toISOString()}`)
}

if (!applyDelete) {
  console.log('Dry run only. Pass --delete to remove these applications and their resumes.')
  await prisma.$disconnect()
  process.exit(0)
}

for (const row of rows) {
  await removeStoredResume(row.resume?.storageKey)
  await prisma.application.delete({ where: { id: row.id } })
  const remaining = await prisma.application.count({ where: { candidateId: row.candidateId } })
  if (remaining === 0) await prisma.candidate.delete({ where: { id: row.candidateId } })
}
console.log(`Deleted ${rows.length} application(s).`)
await prisma.$disconnect()
