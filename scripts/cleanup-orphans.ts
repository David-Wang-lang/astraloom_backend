import { prisma } from '../src/lib/prisma.js'
import { cleanupOrphanedFiles } from '../src/services/storage.js'

const keys = (await prisma.resume.findMany({ select: { storageKey: true } })).map((row) => row.storageKey)
const removed = await cleanupOrphanedFiles(keys)
console.log(`Removed ${removed.files} orphaned resume file(s) and ${removed.quarantine} quarantined file(s).`)
await prisma.$disconnect()
