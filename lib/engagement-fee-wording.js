// The text belongs to the firm. Only the renderer can supply the amounts and
// service names. Substitution is single-pass, including for names containing $.
export const feeFields = [
  ['sentence', 'Recurring fee sentence', 'Our recurring fee is {{fee}}.'],
  ['monthly', 'Monthly total', 'Monthly service total: {{amount}}. Included in this total:'],
  ['bookkeeping', 'Bookkeeping', 'Bookkeeping and other monthly work: {{amount}}'],
  ['consulting', 'Consulting', 'Consulting: {{amount}}'],
  ['payroll', 'Payroll processing', 'Payroll processing: {{amount}}'],
  ['salesTax', 'Sales tax', 'Sales tax filing: {{amount}}'],
  ['retainer', 'Retainer', 'Retainer: {{amount}}.'],
  ['software', 'Software subscriptions', 'Software billed separately each month: {{items}}.'],
  ['cleanup', 'Clean-up', 'Clean-up, one time: {{amount}}.'],
  ['setup', 'Payroll setup', 'Payroll setup, one time: {{amount}}.'],
  ['oneTime', 'Other one-time work', '{{service}}, one time: {{amount}}.'],
  ['annual', 'Annual work', '{{service}}, per year: {{amount}}.'],
  ['adHoc', 'Ad-hoc work', 'Ad-hoc hourly minimums: {{rates}}.'],
]

export const defaultFeeWording = Object.freeze(Object.fromEntries(feeFields.map(([key,,line]) => [key, line])))
export const feeLineLimit = 320

export function feeLineProblem(key, line) {
  if (typeof line !== 'string' || !line.trim()) return 'Enter the wording or restore the original.'
  if (line.length > feeLineLimit) return 'Use at most 320 characters.'
  for (const token of defaultFeeWording[key].match(/{{\w+}}/g)) {
    if (line.split(token).length !== 2) return 'Keep ' + token + ' exactly once.'
    line = line.replace(token, '')
  }
  if (/[{}<>\p{Cc}]/u.test(line)) return 'Use plain text and only the fields shown for this line.'
  if (/\$\s*\d/.test(line)) return 'Remove fixed prices. The proposal supplies the amounts.'
  return ''
}

export function cleanFeeWording(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== feeFields.length) return null
  const clean = {}
  for (const [key] of feeFields) {
    if (!Object.hasOwn(value, key) || feeLineProblem(key, value[key])) return null
    clean[key] = value[key].trim()
  }
  return clean
}

function fill(line, data) {
  return line.replace(/{{(\w+)}}/g, (_, key) => data[key])
}

export function recurringSentence(wording, fee) {
  return fee ? fill(wording?.sentence ?? defaultFeeWording.sentence, { fee }) : ''
}

export function itemizedFees(wording = defaultFeeWording, data) {
  const rows = []
  const add = (key, amount) => {
    if (amount) rows.push(fill(wording[key], { amount }))
  }
  add('retainer', data.retainer)
  if (data.software) rows.push(fill(wording.software, { items: data.software }))
  if (data.monthly) {
    const items = ['bookkeeping','consulting','payroll','salesTax']
      .filter(key => data[key]).map(key => '• ' + fill(wording[key], { amount: data[key] }))
    rows.push([fill(wording.monthly, { amount: data.monthly }), ...items].join('\n'))
  }
  add('cleanup', data.cleanup)
  add('setup', data.setup)
  for (const key of ['oneTime','annual']) {
    for (const item of data[key]) rows.push(fill(wording[key], item))
  }
  if (data.adHoc) rows.push(fill(wording.adHoc, { rates: data.adHoc }))
  return rows.map((line, i) => (i + 1) + '. ' + line).join('\n')
}
