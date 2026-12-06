import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { env } from '../config/env.js'
import { HttpError } from '../lib/errors.js'

const execFileAsync = promisify(execFile)

export type DetectedResume = {
  ext: '.pdf' | '.doc' | '.docx'
  mimeType: string
}

const MIME: Record<DetectedResume['ext'], string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

export function detectResume(buffer: Buffer): DetectedResume {
  if (buffer.length < 8) throw new HttpError(400, 'That file is empty or not a resume we can read.')
  if (buffer.subarray(0, 2).toString('utf8') === 'MZ' || buffer.subarray(0, 4).toString('utf8') === '\u007fELF') {
    throw new HttpError(400, 'Executable files are not allowed.')
  }
  if (buffer.subarray(0, 2).toString('utf8') === '#!') {
    throw new HttpError(400, 'Executable files are not allowed.')
  }
  if (buffer.subarray(0, 5).toString('utf8') === '%PDF-') {
    return { ext: '.pdf', mimeType: MIME['.pdf'] }
  }
  const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  if (buffer.subarray(0, 8).equals(ole)) {
    return { ext: '.doc', mimeType: MIME['.doc'] }
  }
  const zip = buffer.subarray(0, 4).toString('utf8') === 'PK\u0003\u0004'
  const head = buffer.subarray(0, Math.min(buffer.length, 131072)).toString('latin1')
  if (zip && head.includes('word/')) {
    return { ext: '.docx', mimeType: MIME['.docx'] }
  }
  throw new HttpError(400, 'Resume must be a PDF, DOC, or DOCX file.')
}

function storageRoot() {
  return path.resolve(env.RESUME_STORAGE_PATH)
}

export function filesDir() {
  return path.join(storageRoot(), 'files')
}

export function quarantineDir() {
  return path.join(storageRoot(), 'quarantine')
}

export async function ensureStorageDirs() {
  await mkdir(filesDir(), { recursive: true, mode: 0o750 })
  await mkdir(quarantineDir(), { recursive: true, mode: 0o750 })
}

export function resolveStoredFile(storageKey: string) {
  if (!/^[a-f0-9-]+\.(pdf|doc|docx)$/i.test(storageKey)) {
    throw new HttpError(400, 'Invalid resume reference.')
  }
  const root = filesDir()
  const full = path.resolve(root, storageKey)
  if (full !== path.join(root, storageKey)) throw new HttpError(400, 'Invalid resume reference.')
  return full
}

async function scanFile(filePath: string) {
  if (!env.CLAMAV_ENABLED) return
  try {
    await execFileAsync(env.CLAMAV_PATH, ['--no-summary', filePath])
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? Number(error.code) : undefined
    if (code === 1) throw new HttpError(400, 'This file did not pass the security scan.')
    throw new HttpError(503, 'Resume scanning is unavailable. Please try again later.')
  }
}

export async function storeResume(buffer: Buffer) {
  const detected = detectResume(buffer)
  await ensureStorageDirs()
  const storageKey = `${randomUUID()}${detected.ext}`
  const quarantinePath = path.join(quarantineDir(), storageKey)
  const finalPath = path.join(filesDir(), storageKey)
  await writeFile(quarantinePath, buffer, { mode: 0o640 })
  try {
    await scanFile(quarantinePath)
    await rename(quarantinePath, finalPath)
  } catch (error) {
    await rm(quarantinePath, { force: true }).catch(() => undefined)
    await rm(finalPath, { force: true }).catch(() => undefined)
    throw error
  }
  return {
    storageKey,
    mimeType: detected.mimeType,
    sizeBytes: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    location: finalPath,
  }
}

export async function removeStoredResume(storageKey: string | null | undefined) {
  if (!storageKey) return
  try {
    await rm(resolveStoredFile(storageKey), { force: true })
  } catch {
    // A missing file should not block the database cleanup.
  }
  await rm(path.join(quarantineDir(), path.basename(storageKey)), { force: true }).catch(() => undefined)
}

export async function readStoredResume(storageKey: string) {
  const full = resolveStoredFile(storageKey)
  return readFile(full)
}

async function sweep(dir: string, known: Set<string>) {
  let names: string[] = []
  try {
    names = await readdir(dir)
  } catch {
    return 0
  }
  const cutoff = Date.now() - 60 * 60 * 1000
  let removed = 0
  for (const name of names) {
    if (known.has(name)) continue
    const full = path.join(dir, name)
    const info = await stat(full).catch(() => null)
    if (!info?.isFile() || info.mtimeMs > cutoff) continue
    await rm(full, { force: true })
    removed += 1
  }
  return removed
}

export async function cleanupOrphanedFiles(knownKeys: string[]) {
  await ensureStorageDirs()
  const known = new Set(knownKeys)
  const files = await sweep(filesDir(), known)
  const quarantine = await sweep(quarantineDir(), new Set())
  return { files, quarantine }
}
