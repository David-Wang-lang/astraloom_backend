import { config as loadEnv } from 'dotenv'
import { hashPassword } from '../src/services/auth.js'
import { prisma } from '../src/lib/prisma.js'

loadEnv()

const departments = [
  'Software Engineering',
  'AI and Automation',
  'Cloud and DevOps',
  'Quality Assurance',
  'UI/UX Design',
  '3D Modeling and Animation',
  'Digital Media',
  'Civil Engineering',
  'Business Development',
  'Operations',
]

const sources = [
  ['website', 'Website'],
  ['linkedin', 'LinkedIn'],
  ['referral', 'Referral'],
  ['other', 'Other'],
] as const

function slugify(input: string) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

async function main() {
  for (const [index, name] of departments.entries()) {
    const slug = slugify(name)
    await prisma.department.upsert({
      where: { slug },
      update: { name, sortOrder: index, active: true },
      create: { name, slug, sortOrder: index },
    })
  }

  for (const [key, label] of sources) {
    await prisma.recruitmentSource.upsert({
      where: { key },
      update: { label },
      create: { key, label },
    })
  }

  const recruitmentEmail = process.env.RECRUITMENT_EMAIL || 'hello@astraloom.pro'
  await prisma.systemSetting.upsert({
    where: { key: 'recruitmentEmail' },
    update: { value: { email: recruitmentEmail } },
    create: { key: 'recruitmentEmail', value: { email: recruitmentEmail } },
  })

  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  const password = process.env.ADMIN_PASSWORD
  const name = process.env.ADMIN_NAME?.trim() || 'AstraLoom Admin'
  if (!email || !password) {
    console.log('ADMIN_EMAIL or ADMIN_PASSWORD is not set, so no administrator was created.')
  } else if (password.length < 10) {
    throw new Error('ADMIN_PASSWORD must be at least 10 characters.')
  } else {
    const existing = await prisma.user.findUnique({ where: { email } })
    if (!existing) {
      await prisma.user.create({
        data: { email, name, role: 'SUPER_ADMIN', passwordHash: await hashPassword(password) },
      })
      console.log(`Created super admin ${email}`)
    } else if (process.env.ADMIN_RESET_PASSWORD === 'true') {
      await prisma.user.update({
        where: { email },
        data: { passwordHash: await hashPassword(password), active: true, name },
      })
      console.log(`Reset password for ${email}`)
    } else {
      console.log(`Admin ${email} already exists. Set ADMIN_RESET_PASSWORD=true to replace the password.`)
    }
  }
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
