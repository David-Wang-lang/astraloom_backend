export function confirmationMessage(input: {
  recruitmentEmail: string
  reference: string
  jobTitle: string
  candidateName: string
}) {
  const subject = `Application Confirmation - ${input.reference}`
  const body = [
    'Hi AstraLoom Recruitment Team,',
    '',
    `I have successfully submitted my application for the ${input.jobTitle} position.`,
    '',
    `Application Reference: ${input.reference}`,
    '',
    'I look forward to hearing from you regarding the next steps.',
    '',
    'Thank you,',
    input.candidateName,
  ].join('\n')

  const subjectQuery = encodeURIComponent(subject)
  const bodyQuery = encodeURIComponent(body)
  const to = input.recruitmentEmail
  return {
    status: 'NOT_RECEIVED' as const,
    recruitmentEmail: to,
    subject,
    body,
    mailto: `mailto:${to}?subject=${subjectQuery}&body=${bodyQuery}`,
    gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${subjectQuery}&body=${bodyQuery}`,
    outlook: `https://outlook.live.com/mail/0/deeplink/compose?to=${encodeURIComponent(to)}&subject=${subjectQuery}&body=${bodyQuery}`,
  }
}
