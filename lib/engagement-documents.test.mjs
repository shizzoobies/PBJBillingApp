import { describe, expect, it } from 'vitest'

import { assembleEngagement } from './engagement-assemble.js'
import { buildEngagementDocuments } from './engagement-documents.js'
import { esignMarkdownBuilder } from './engagement-esign.js'
import { buildLetterPdf } from './letter-pdf.js'
import { DEFAULT_ENGAGEMENT_SECTIONS } from './engagement-sections.js'
import { engagementValues } from './engagement-values.js'
import { defaultProposalPricing, priceProposal } from './proposal-pricing.js'

/**
 * An engagement letter's two documents (docs/plans/engagements-2026-10.md 2A): the
 * cover email and the PDF, built like the Letters ones but filled with the
 * engagement values and addressed to the party.
 */

const NOW = new Date('2026-10-08T16:00:00Z')
const catalog = defaultProposalPricing()
const priced = priceProposal({
  catalog,
  rates: catalog.rates,
  inputs: { balanceSheetAccounts: 20, employees: 10 },
  selections: [{ serviceId: 'reconciliations' }, { serviceId: 'payroll' }],
})
const figures = { ...priced, paymentTerms: '' }
const party = {
  company: 'Acme <Books> & Co',
  contactName: 'Pat Doe',
  email: 'pat@acme.test',
  addressLine1: '12 Main St',
  city: 'Nashville',
  state: 'TN',
  postalCode: '37201',
}
const firmSettings = { name: 'PB&J Strategic Accounting', email: 'hello@pbjsa.com', phone: '615-555-0100' }
const assembled = assembleEngagement({ sections: DEFAULT_ENGAGEMENT_SECTIONS, snapshot: figures, kind: 'original' })
const engagement = { kind: 'original', party, figures, retainerAmount: 490, ...assembled }
const values = engagementValues({ engagement, firmSettings, now: NOW, senderName: 'Brittany Patrice' })

const fakePdf = (seen) => async (args) => {
  seen.push(args)
  return Buffer.from('%PDF-fake')
}
const build = (over = {}) => {
  const seen = []
  return buildEngagementDocuments({ engagement, values, firmSettings, buildPdf: fakePdf(seen), ...over }).then(
    (result) => ({ ...result, seen }),
  )
}

function pdfText(buffer) {
  const raw = buffer.toString('latin1')
  const runs = []
  for (const match of raw.matchAll(/\[([^\]]*)\]\s*TJ/g)) runs.push(match[1])
  return runs
    .map((run) =>
      [...run.matchAll(/<([0-9A-Fa-f]*)>/g)]
        .map((hex) => Buffer.from(hex[1], 'hex').toString('latin1'))
        .join(''),
    )
    .join('\n')
}

describe('buildEngagementDocuments', () => {
  it('formats the template only, escapes HTML and keeps both bullets in the signing preview', async () => {
    const body = '• [u]See **{{client_name}}** today[/u].\n• **[u]Review[/u] now**'
    const draft = { ...engagement, letterBody: body, emailBody: body }
    const supplied = { ...values, client_name: '<script>[u]literal[/u]**data**</script>' }
    const { email, seen } = await build({ engagement: draft, values: supplied })
    expect(email.html).toContain('<u><strong>&lt;script&gt;[u]literal[/u]**data**&lt;/script&gt;</strong></u>')
    expect(email.html).not.toContain('<script>')
    expect(email.text).toContain('• See ' + supplied.client_name + ' today.\n• Review now')
    expect(seen[0].paragraphs[0]).toContainEqual({ text: supplied.client_name, bold: true, underline: true })
    const signed = await build({ engagement: draft, buildPdf: esignMarkdownBuilder })
    expect(signed.pdf).toContain('• See **Acme')
    expect(signed.pdf).toContain('• **Review** **now**')
    expect(signed.pdf).not.toContain('[u]')
    expect(signed.pdf).not.toContain('[/u]')
  })

  it('draws a single underline only on the formatted text in the actual PDF', async () => {
    const render = (letterBody) => build({
      engagement: { ...engagement, letterBody },
      buildPdf: (args) => buildLetterPdf({ ...args, compress: false }),
    })
    const formatted = await render('• [u]Review[/u] now')
    const plain = await render('• Review now')
    const countStrokes = (buffer) => buffer.toString('latin1').match(/^S$/gm)?.length ?? 0
    expect(countStrokes(formatted.pdf)).toBe(countStrokes(plain.pdf) + 1)
    expect(pdfText(formatted.pdf).replaceAll('\n', '')).toContain('\x95 Review now')
    const list = await render('• [u]First[/u]\n• [u]Second[/u]')
    const bullets = [...list.pdf.toString('latin1').matchAll(/([\d.]+) ([\d.]+) Tm\n[^\n]* Tf\n\[<9520>/g)]
    expect(bullets).toHaveLength(2)
    expect(bullets[1][1]).toBe(bullets[0][1])
    expect(Number(bullets[1][2])).toBeLessThan(Number(bullets[0][2]))
  })

  it('fills the subject and the email from the engagement values', async () => {
    const { email, fill } = await build()
    expect(email.subject).toBe('Engagement letter - Acme <Books> & Co')
    expect(email.text.startsWith('Hi Pat,\n\nThank you for choosing PB&J Strategic Accounting.')).toBe(true)
    expect(email.text).toContain('Thank you,\nBrittany Patrice')
    expect(email.text).toContain('hello@pbjsa.com')
    expect(email.text).not.toContain('{{')
    expect(fill).toEqual({ missing: [], unknown: [], retired: [] })
  })

  it('escapes the email HTML and renders **bold** as <strong>, the plain text without markers', async () => {
    const { email } = await build({
      engagement: { ...engagement, emailBody: 'Hi **{{contact_first_name}}**,\n\nFor <b>{{client_name}}</b>' },
    })
    expect(email.html).toContain('Hi <strong>Pat</strong>,')
    expect(email.html).toContain('For &lt;b&gt;Acme &lt;Books&gt; &amp; Co&lt;/b&gt;')
    expect(email.html).not.toContain('<b>')
    expect(email.text).toContain('Hi Pat,')
    expect(email.text).not.toContain('**')
  })

  it('hands the renderer the filled letter, addressed to the party, dated today, titled with the subject', async () => {
    const { seen, pdfFilename, pdf } = await build()
    expect(seen).toHaveLength(1)
    const [args] = seen
    expect(args.client).toEqual({
      name: 'Acme <Books> & Co',
      addressLine1: '12 Main St',
      addressLine2: '',
      city: 'Nashville',
      state: 'TN',
      postalCode: '37201',
    })
    expect(args.dateLabel).toBe('October 8, 2026')
    expect(args.title).toBe('Engagement letter - Acme <Books> & Co')
    expect(args.firmSettings).toBe(firmSettings)
    expect(args.bodyText.startsWith('Dear Pat Doe,')).toBe(true)
    expect(args.bodyText).toContain('Monthly services\n\nEach month we will provide')
    expect(args.bodyText).not.toContain('**')
    expect(args.paragraphs.find((runs) => runs[0].text === 'Monthly services')).toEqual([
      { text: 'Monthly services', bold: true },
    ])
    expect(args.bodyText).toContain('- Reconciliations\n- Payroll')
    expect(args.bodyText).toContain('The fee for this monthly work is $490.00 per month.')
    expect(args.bodyText).toContain('A retainer of $490.00 is due when you return this letter signed.')
    expect(args.bodyText).toContain('Payment terms: Due on receipt.')
    expect(args.bodyText).toContain('Name: Pat Doe')
    expect(args.bodyText).not.toContain('{{')
    expect(pdf.toString('latin1')).toBe('%PDF-fake')
    expect(pdfFilename).toBe('Engagement-Letter-Acme-Books-Co-2026.pdf')
  })

  it('hands the PDF the letter as bold runs and never a literal **, the signature block intact', async () => {
    const { seen } = await build()
    const [{ paragraphs, bodyText }] = seen
    const allText = paragraphs.flat().map((run) => run.text).join('\n')
    expect(allText).not.toContain('**')
    expect(bodyText).not.toContain('**')
    // Every section title is its own bold paragraph; the intro has none.
    const titles = paragraphs.filter((runs) => runs.length === 1 && runs[0].bold).map((runs) => runs[0].text)
    expect(titles).toEqual(['Monthly services', 'Payroll', 'Fees and payment', 'Terms of our engagement', 'Agreement'])
    // A run-in bold label inside a paragraph.
    expect(paragraphs).toContainEqual([
      { text: 'Your responsibilities.', bold: true },
      expect.objectContaining({ bold: false }),
    ])
    // The signature block's lines survive as one paragraph each block.
    expect(paragraphs).toContainEqual([{ text: 'Sincerely,\nBrittany Patrice\nPB&J Strategic Accounting', bold: false }])
    expect(paragraphs).toContainEqual([
      {
        text: 'Agreed and accepted:\nSignature: ______________________\nName: Pat Doe\nTitle: ______________\nfor Acme <Books> & Co\nDate: ______________',
        bold: false,
      },
    ])
    // A blank optional sentence (no software on this proposal) leaves no empty paragraph.
    expect(paragraphs.every((runs) => runs.some((run) => run.text.trim()))).toBe(true)
  })

  it('**{{client_name}}** bolds the name; a value containing ** prints literally', async () => {
    const starry = { ...values, client_name: 'A**B Co', contact_first_name: 'Pat' }
    const { seen, email } = await build({
      values: starry,
      engagement: {
        ...engagement,
        subject: '**Letter** for {{client_name}}',
        emailBody: 'Hi **{{contact_first_name}}**, for {{client_name}}.',
        letterBody: 'For **{{client_name}}** and {{client_name}}.',
      },
    })
    expect(seen[0].paragraphs).toEqual([
      [
        { text: 'For ', bold: false },
        { text: 'A**B Co', bold: true },
        { text: ' and A**B Co.', bold: false },
      ],
    ])
    expect(email.html).toContain('Hi <strong>Pat</strong>, for A**B Co.')
    expect(email.text).toContain('Hi Pat, for A**B Co.')
    expect(email.subject).toBe('Letter for A**B Co')
    const after = await build({
      values: { ...starry, client_name: 'A**B' },
      engagement: { ...engagement, subject: '{{client_name}} **x**' },
    })
    expect(after.email.subject).toBe('A**B x')
  })

  it('falls back to the linked client for the address, and names a prospect with no company by the contact', async () => {
    const client = { name: 'Acme Holdings', addressLine1: '9 Side St', city: 'Memphis', state: 'TN', postalCode: '38103' }
    const bare = { ...engagement, party: { contactName: 'Sam Lee' } }
    const { seen, pdfFilename } = await build({
      engagement: bare,
      values: engagementValues({ engagement: bare, now: NOW }),
      client,
    })
    expect(seen[0].client).toMatchObject({ name: 'Sam Lee', addressLine1: '9 Side St', city: 'Memphis' })
    expect(pdfFilename).toBe('Engagement-Letter-Sam-Lee-2026.pdf')
  })

  it('reports missing and unknown placeholders across the three boxes, and keeps a typo visible', async () => {
    const { fill, email, seen } = await build({
      engagement: {
        ...engagement,
        subject: '{{clientname}} letter',
        emailBody: 'Fee {{cleanup_fee}}',
        letterBody: '{{hourly_rate}} and {{clientname}}',
      },
    })
    expect(fill).toEqual({ missing: ['cleanup_fee'], unknown: ['clientname'], retired: ['hourly_rate'] })
    expect(email.subject).toBe('{{clientname}} letter')
    expect(seen[0].bodyText).toBe('{{hourly_rate}} and {{clientname}}')
  })

  it('a blank subject falls back to the firm, and a bolded one goes out plain', async () => {
    expect((await build({ engagement: { ...engagement, subject: '  ' } })).email.subject).toBe(
      'Engagement letter from PB&J Strategic Accounting',
    )
    expect((await build({ engagement: { ...engagement, subject: 'A **bold**\nsubject' } })).email.subject).toBe(
      'A bold subject',
    )
  })

  it('returns pdfError, not a throw, when the renderer fails', async () => {
    const result = await buildEngagementDocuments({
      engagement,
      values,
      firmSettings,
      buildPdf: () => {
        throw 'plain string'
      },
    })
    expect(result.pdf).toBeNull()
    expect(result.pdfError).toBeInstanceOf(Error)
    expect(result.pdfError.message).toBe('plain string')
    expect(result.email.subject).toBe('Engagement letter - Acme <Books> & Co')
  })

  it('writes the filled letter onto the real PDF', async () => {
    const { pdf, pdfError } = await buildEngagementDocuments({
      engagement,
      values,
      firmSettings,
      buildPdf: (args) => import('./letter-pdf.js').then((mod) => mod.buildLetterPdf({ ...args, compress: false })),
    })
    expect(pdfError).toBeNull()
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    const text = pdfText(pdf)
    expect(text).toContain('Dear Pat Doe,')
    expect(text).toContain('October 8, 2026')
    expect(text).toContain('Agreed and accepted:')
    expect(text).not.toContain('{{')
  })

  it('never throws on an empty engagement', async () => {
    const result = await buildEngagementDocuments({ engagement: null, values: null, buildPdf: fakePdf([]) })
    expect(result.email.subject).toBe('Engagement letter from PB&J Strategic Accounting')
    expect(result.fill).toEqual({ missing: [], unknown: [], retired: [] })
    expect(result.pdfFilename).toBe('Engagement-Letter-client.pdf')
  })
})
