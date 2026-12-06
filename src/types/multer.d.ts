declare module 'multer' {
  import type { RequestHandler } from 'express'

  export interface File {
    fieldname: string
    originalname: string
    encoding: string
    mimetype: string
    size: number
    buffer: Buffer
  }

  export interface Options {
    storage?: unknown
    limits?: { fileSize?: number; files?: number }
  }

  export interface Multer {
    single(fieldName: string): RequestHandler
  }

  export class MulterError extends Error {
    code: string
    constructor(code: string, field?: string)
  }

  export function memoryStorage(): unknown

  function multer(options?: Options): Multer
  export default multer
}
