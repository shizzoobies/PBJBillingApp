import { defaultFeeWording, type FeeWording } from '../../lib/engagement-fee-wording.js'
import { useState } from 'react'
import { templateWarnings } from '../../lib/engagement-summary.js'
import './EngagementTerms.css'

export function FixedTermsWarning({ body }: { body: string }) {
  const messages = templateWarnings(body)
  if (!messages.length) return null
  return <div className="engagement-caution">{messages.join(' ')}</div>
}

const suggestions: Record<string, [string, string]> = {
  services_monthly: ['bookkeeping_scope', 'Bookkeeping from the proposal'],
  cleanup: ['cleanup_scope', 'Clean-up from the proposal'],
  payroll: ['payroll_scope', 'Payroll from the proposal'],
  fees: ['fee_breakdown', 'Itemized proposal fees'],
  consulting: ['client_name', 'Client name'],
}
const feeSentence = /{{\s*fee_sentence\s*}}/i
const fee = /{{\s*fee\s*}}/i

export function EngagementSuggestions({ wording = defaultFeeWording, sectionKey, title, body, box, setBody }: {
  wording?: FeeWording
  sectionKey: string
  title: string
  body: string
  box: () => HTMLTextAreaElement | null
  setBody: (body: string) => void
}) {
  const [prior, setPrior] = useState<{ before: string; after: string } | null>(null)
  const extra = /ad[ -]?hoc|upon request|additional services/i.test(title)
  const choice = extra ? ['additional_services', 'Optional work from the proposal'] : suggestions[sectionKey]
  const fees = sectionKey === 'fees' || feeSentence.test(body) || fee.test(body)
  if (!choice && !fees) return null
  const apply = (after: string) => {
    setPrior({ before: body, after })
    setBody(after)
  }
  function insert(key: string) {
    const input = box()
    if (!input) return
    const text = '{{' + key + '}}'
    const start = input.selectionStart
    const end = input.selectionEnd
    const caret = start + text.length
    apply(body.slice(0,start) + text + body.slice(end))
    requestAnimationFrame(() => {
      input.focus()
      input.setSelectionRange(caret, caret)
    })
  }
  const preview = body.split('\n').find(line => fee.test(line) || feeSentence.test(line))
  return (
    <details className="engagement-suggestions">
      <summary>{fees ? 'Edit fee wording and itemize amounts' : 'Use proposal details'}</summary>
      <p>Select the words to replace in the box above, or place the cursor where the new field belongs. Save the sections only after checking the result.</p>
      {choice?.[0] === 'payroll_scope' && <p>Choose both the Payroll group and the Payroll setup service to cover setup-only proposals.</p>}
      {extra && <p>Choose Always and use this field alone to omit the section when there are no optional services.</p>}
      {fees && <p>To change the default text for new drafts, open Fee wording above Engagement sections. Use itemized fees in place of existing fee lines. The monthly total already includes consulting, payroll processing and sales tax filing. Keep your payment terms and any separate filing charges.</p>}
      <div className="engagement-actions">
        {choice && <button className="ghost-action" type="button" onClick={() => insert(choice[0])}>{choice[1]}</button>}
        {fees && (
          <>
            {!feeSentence.test(body) && <button className="ghost-action" type="button" onClick={() => insert('fee_sentence')}>Insert default fee sentence</button>}
            {feeSentence.test(body) ?
              <button className="ghost-action" type="button" onClick={() => apply(body.replace(feeSentence, () => wording.sentence))}>Make fee sentence editable</button> :
              <button className="ghost-action" type="button" onClick={() => insert('fee')}>Insert recurring fee</button>}
            <button className="ghost-action" type="button" onClick={() => insert('ad_hoc_rates')}>Ad-hoc minimums</button>
          </>
        )}
        {prior && body === prior.after && <button type="button" className="ghost-action" onClick={() => { setBody(prior.before); setPrior(null) }}>Undo insertion</button>}
      </div>
      {fees && <p>Keep {'{{fee}}'} for the amount and period. Use this sentence only with a recurring fee. Find individual amounts in the full list of fields.</p>}
      {preview && <p className="engagement-example"><strong>Example only</strong><br />{preview.replace(feeSentence, () => wording.sentence).replace(fee, '$500.00 per month')}</p>}
    </details>
  )
}
