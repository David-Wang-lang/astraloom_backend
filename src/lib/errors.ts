import type { ZodError } from 'zod'
import { Prisma } from '@prisma/client'

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: { field: string; message: string }[],
  ) {
    super(message)
  }
}

export function zodError(error: ZodError) {
  const details = error.issues.map((issue) => ({
    field: issue.path.join('.') || 'body',
    message: issue.message,
  }))
  return new HttpError(400, details[0]?.message || 'Please check the form and try again.', details)
}

export function normalizeError(error: unknown): HttpError {
  if (error instanceof HttpError) return error
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return new HttpError(409, 'That record already exists.')
    if (error.code === 'P2025') return new HttpError(404, 'That record was not found.')
  }
  return new HttpError(500, 'Something went wrong. Please try again.')
}
