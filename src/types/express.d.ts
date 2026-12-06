import type { UserRole } from '@prisma/client'

declare global {
  namespace Express {
    interface Request {
      id: string
      file?: {
        fieldname: string
        originalname: string
        encoding: string
        mimetype: string
        size: number
        buffer: Buffer
      }
      user?: {
        id: string
        email: string
        name: string
        role: UserRole
        sessionId: string
      }
    }
  }
}

export {}
