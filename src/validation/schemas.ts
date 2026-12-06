import { z } from 'zod'
import {
  APPLICATION_STATUS_TO_DB,
  EMPLOYMENT_TO_DB,
  JOB_STATUS_TO_DB,
  SOURCE_KEYS,
  WORK_AUTHORIZATION,
} from '../lib/enums.js'

const lineList = (maxItems: number) =>
  z
    .array(z.string().trim().min(1).max(500))
    .max(maxItems)
    .optional()
    .default([])

const phone = (required: boolean) =>
  z
    .string()
    .trim()
    .max(30)
    .superRefine((value, ctx) => {
      if (!value) {
        if (required) ctx.addIssue({ code: 'custom', message: 'Please enter your phone number.' })
        return
      }
      if (!/^\+?[0-9][0-9\s().-]*$/.test(value)) {
        ctx.addIssue({ code: 'custom', message: 'Enter a phone number, like +63 900 000 0000.' })
        return
      }
      const digits = value.replace(/\D/g, '').length
      if (digits < 8 || digits > 15) {
        ctx.addIssue({ code: 'custom', message: 'A phone number needs 8 to 15 digits.' })
      }
    })

export const jobWriteSchema = z.object({
  title: z.string().trim().min(2, 'Please enter a job title.').max(120),
  slug: z
    .union([
      z.literal(''),
      z
        .string()
        .trim()
        .min(1)
        .max(80)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug may only contain lowercase letters, numbers, and dashes.'),
    ])
    .optional(),
  department: z.string().trim().max(80).optional().default(''),
  location: z.string().trim().max(120).optional().default('Remote'),
  employmentType: z
    .string()
    .refine((value) => value in EMPLOYMENT_TO_DB, 'Choose a valid employment type.')
    .optional()
    .default('full-time'),
  remote: z.boolean().optional().default(true),
  status: z
    .string()
    .refine((value) => value in JOB_STATUS_TO_DB, 'Choose a valid status.')
    .optional()
    .default('draft'),
  salaryRange: z.string().trim().max(80).optional().default(''),
  tags: z.array(z.string().trim().min(1).max(80)).max(10).optional().default([]),
  summary: z.string().trim().max(400).optional().default(''),
  description: z.string().trim().max(10000).optional().default(''),
  responsibilities: lineList(50),
  requirements: lineList(50),
  preferredQualifications: lineList(50),
  experienceLevel: z.string().trim().max(80).optional().default(''),
  applicationDeadline: z.union([z.string().datetime(), z.string().date(), z.literal(''), z.null()]).optional(),
  screeningQuestions: z
    .array(
      z.object({
        prompt: z.string().trim().min(2).max(300),
        required: z.boolean().optional().default(false),
      }),
    )
    .max(20)
    .optional(),
})

const optionalLines = z.array(z.string().trim().min(1).max(500)).max(50).optional()

export const jobPatchSchema = z.object({
  title: z.string().trim().min(2, 'Please enter a job title.').max(120).optional(),
  slug: z
    .union([
      z.literal(''),
      z
        .string()
        .trim()
        .min(1)
        .max(80)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug may only contain lowercase letters, numbers, and dashes.'),
    ])
    .optional(),
  department: z.string().trim().max(80).optional(),
  location: z.string().trim().max(120).optional(),
  employmentType: z.string().refine((value) => value in EMPLOYMENT_TO_DB, 'Choose a valid employment type.').optional(),
  remote: z.boolean().optional(),
  status: z.string().refine((value) => value in JOB_STATUS_TO_DB, 'Choose a valid status.').optional(),
  salaryRange: z.string().trim().max(80).optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(10).optional(),
  summary: z.string().trim().max(400).optional(),
  description: z.string().trim().max(10000).optional(),
  responsibilities: optionalLines,
  requirements: optionalLines,
  preferredQualifications: optionalLines,
  experienceLevel: z.string().trim().max(80).optional(),
  applicationDeadline: z.union([z.string().datetime(), z.string().date(), z.literal(''), z.null()]).optional(),
  screeningQuestions: z
    .array(z.object({ prompt: z.string().trim().min(2).max(300), required: z.boolean().optional() }))
    .max(20)
    .optional(),
})

export const applicationFieldsSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your full name.').max(120),
  country: z.string().trim().min(2, 'Please choose your country.').max(80),
  workAuthorization: z.enum(WORK_AUTHORIZATION, { errorMap: () => ({ message: 'Please choose your work authorization.' }) }),
  email: z.string().trim().email('Please enter a valid email address.').max(200),
  phone: phone(true),
  whatsapp: phone(false).optional().default(''),
  telegram: z.string().trim().max(64).optional().default(''),
  contactInfo: z.string().trim().max(2000).optional().default(''),
  languages: z.string().trim().min(1, 'Please list at least one language you speak.').max(300),
  website: z.string().max(200).optional().default(''),
  consent: z.literal('true', { errorMap: () => ({ message: 'Please agree so we can process your application.' }) }),
  source: z.enum(SOURCE_KEYS).optional().default('website'),
  idempotencyKey: z.string().uuid().optional().or(z.literal('')).optional(),
  screeningAnswers: z.string().max(20000).optional().default(''),
})

export const applicationPatchSchema = z
  .object({
    status: z.string().refine((value) => value in APPLICATION_STATUS_TO_DB, 'Choose a valid status.'),
    notes: z.string().max(5000),
    emailConfirmationStatus: z.enum(['NOT_RECEIVED', 'RECEIVED', 'MANUALLY_VERIFIED']),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update.')

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.').max(200),
})

export const forgotSchema = z.object({
  email: z.string().trim().email().max(200),
})

export const resetSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(10, 'Password must be between 10 and 200 characters.').max(200),
})

export const userCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  password: z.string().min(10).max(200),
  role: z.enum(['SUPER_ADMIN', 'ADMIN', 'RECRUITER', 'VIEWER']),
})

export const userPatchSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    role: z.enum(['SUPER_ADMIN', 'ADMIN', 'RECRUITER', 'VIEWER']),
    active: z.boolean(),
    password: z.string().min(10).max(200),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update.')

export const settingsPatchSchema = z.object({
  recruitmentEmail: z.string().trim().email().max(200),
})

export const listQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  department: z.string().trim().max(80).optional(),
  employmentType: z.string().optional(),
  location: z.string().trim().max(120).optional(),
  remote: z.enum(['true', 'false']).optional(),
  status: z.string().optional(),
  job: z.string().optional(),
  emailConfirmation: z.enum(['NOT_RECEIVED', 'RECEIVED', 'MANUALLY_VERIFIED']).optional(),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
})
