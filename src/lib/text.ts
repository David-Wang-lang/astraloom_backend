export function slugify(input: string) {
  const slug = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return slug
}

export function splitName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return {
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' '),
  }
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

export function parseLanguages(value: string) {
  return [...new Set(value.split(',').map((part) => part.trim()).filter(Boolean))].slice(0, 20)
}

export function safeDownloadName(name: string) {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^\.+/, '')
  return (cleaned || 'resume').slice(0, 120)
}
