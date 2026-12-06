import type { ApplicationStatus, EmploymentType, JobStatus } from '@prisma/client'

export const JOB_STATUS_TO_API: Record<JobStatus, string> = {
  DRAFT: 'draft',
  PUBLISHED: 'open',
  CLOSED: 'closed',
  ARCHIVED: 'archived',
}

export const JOB_STATUS_TO_DB: Record<string, JobStatus> = {
  draft: 'DRAFT',
  open: 'PUBLISHED',
  closed: 'CLOSED',
  archived: 'ARCHIVED',
}

export const EMPLOYMENT_TO_API: Record<EmploymentType, string> = {
  FULL_TIME: 'full-time',
  PART_TIME: 'part-time',
  CONTRACT: 'contract',
  FREELANCE: 'freelance',
  INTERNSHIP: 'internship',
}

export const EMPLOYMENT_TO_DB: Record<string, EmploymentType> = {
  'full-time': 'FULL_TIME',
  'part-time': 'PART_TIME',
  contract: 'CONTRACT',
  freelance: 'FREELANCE',
  internship: 'INTERNSHIP',
}

/** Public API keeps the labels the existing careers dashboard already uses. */
export const APPLICATION_STATUS_TO_API: Record<ApplicationStatus, string> = {
  NEW: 'new',
  UNDER_REVIEW: 'reviewing',
  SHORTLISTED: 'shortlisted',
  INTERVIEW_SCHEDULED: 'interview',
  REJECTED: 'rejected',
  HIRED: 'hired',
  WITHDRAWN: 'withdrawn',
}

export const APPLICATION_STATUS_TO_DB: Record<string, ApplicationStatus> = {
  new: 'NEW',
  reviewing: 'UNDER_REVIEW',
  shortlisted: 'SHORTLISTED',
  interview: 'INTERVIEW_SCHEDULED',
  rejected: 'REJECTED',
  hired: 'HIRED',
  withdrawn: 'WITHDRAWN',
}

export const WORK_AUTHORIZATION = [
  'Citizen or permanent resident of my country',
  'Authorized to work as a remote contractor',
  'Valid work visa or permit',
  'Need visa sponsorship',
  'Other (explain in contact info)',
] as const

export const SOURCE_KEYS = ['website', 'linkedin', 'referral', 'other'] as const
