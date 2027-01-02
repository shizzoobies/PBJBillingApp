import { useEffect, useState } from 'react'
import {
  cleanFeeWording, defaultFeeWording, feeFields, feeLineLimit, feeLineProblem, itemizedFees, recurringSentence,
  type FeeKey, type FeeWording,
} from '../../lib/engagement-fee-wording.js'
import { saveFeeWordingRequest } from '../lib/api'
import type { FirmSettings } from '../lib/types'
import { CollapsibleSection } from './SectionKit'
import './FeeWordingSection.css'

const example = {
  retainer: '$500.00', software: 'Accounting software ($45.00)', monthly: '$950.00',
  bookkeeping: '$600.00', consulting: '$100.00', payroll: '$175.00', salesTax: '$75.00',
  cleanup: '$300.00', setup: '$150.00', oneTime: [{ service: 'Training', amount: '$200.00' }],
  annual: [{ service: 'Business tax return', amount: '$900.00' }],
  adHoc: 'Bookkeeper $85.00, Accountant $135.00, Controller / CFO $160.00',
}

export function FeeWordingSection({ saved, onSaved, section, showFees }: {
  section?: { body: string; title: string; active: boolean }
  showFees: () => void
  saved?: FeeWording
  onSaved: (updated: FirmSettings) => void
}) {
  const [edit, setEdit] = useState<{ before: FeeWording | null; value: FeeWording } | null>(null)
  const [key, setKey] = useState<FeeKey>('monthly')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const value = edit?.value ?? saved ?? defaultFeeWording
  const original = (edit ? edit.before : saved) ?? defaultFeeWording
  const dirty = feeFields.some(([k]) => value[k].trim() !== original[k])
  const invalid = feeFields.find(([k]) => feeLineProblem(k, value[k]))

  useEffect(() => {
    if (!dirty) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function change(field: FeeKey, text: string) {
    const next = { ...value, [field]: text }
    setEdit({ before: edit ? edit.before : saved ?? null, value: next })
    setError('')
    setNotice('')
  }

  async function save() {
    const clean = cleanFeeWording(value)
    if (!edit || !clean || saving || !dirty) return
    setSaving(true)
    setError('')
    try {
      const updated = await saveFeeWordingRequest(clean, edit.before)
      onSaved(updated)
      setEdit(null)
      setNotice('Saved for new engagement drafts.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Your edits are still here.')
    } finally {
      setSaving(false)
    }
  }

  function editor(field: FeeKey) {
    const problem = feeLineProblem(field, value[field])
    const id = 'fee-line-' + field
    return <div className="fee-line">
      <textarea id={id} rows={3} maxLength={feeLineLimit} value={value[field]}
        aria-invalid={!!problem} aria-describedby={problem ? id + '-error' : id + '-help'}
        onChange={event => change(field, event.target.value)} />
      {problem ? <span id={id + '-error'} className="form-error">{problem}</span> :
        <span id={id + '-help'}>Keep {defaultFeeWording[field].match(/{{\w+}}/g)?.join(' and ')} for the proposal details.</span>}
      {value[field] !== defaultFeeWording[field] && <button type="button" className="ghost-action"
        onClick={() => change(field, defaultFeeWording[field])}>Restore original {field === 'sentence' ? 'sentence' : 'line'}</button>}
    </div>
  }

  const usesSentence = /{{\s*fee_sentence\s*}}/i.test(section?.body ?? '')
  const usesList = /{{\s*fee_breakdown\s*}}/i.test(section?.body ?? '')
  const usage = !section?.active ? 'This section is off.' :
    usesList && usesSentence ? 'Both fields are in use. Check for repeated fees.' :
    usesList ? 'This section uses the itemized fees below.' :
    usesSentence ? 'This section uses the recurring sentence below.' :
    'This section has its own wording. Edit it directly or replace the relevant lines with one of the fields below.'

  return <CollapsibleSection title="Fee wording" kicker="Engagements" defaultCollapsed id="fee-wording"
    headerAction={dirty ? <span className="status-pill">Unsaved</span> : undefined}>
    <p className="muted-text">Set the wording for new drafts. Prices come from the proposal. Existing drafts and signed agreements keep their wording.</p>
    {section && <div className="fee-usage">
      <span><strong>{section.title || 'Fees'}</strong> {usage}</span>
      <button type="button" className="ghost-action" onClick={showFees}>Open fee section</button>
    </div>}
    <div className="fee-layout">
      <fieldset disabled={saving} className="fee-edit">
        <label htmlFor="fee-line-sentence">Recurring fee sentence <code>{'{{fee_sentence}}'}</code></label>
        {editor('sentence')}
        <label htmlFor="fee-choice">Itemized fees <code>{'{{fee_breakdown}}'}</code></label>
        <select id="fee-choice" value={key} onChange={event => setKey(event.target.value as FeeKey)}>
          {feeFields.slice(1).map(([k, label]) => <option key={k} value={k}>{label}{feeLineProblem(k, value[k]) ? ' (check wording)' : ''}</option>)}
        </select>
        <label className="fee-detail-label" htmlFor={'fee-line-' + key}>{feeFields.find(([k]) => k === key)?.[1]} wording</label>
        {editor(key)}
      </fieldset>
      <section className="fee-example" aria-label="Example letter wording">
        <h3>Example with sample prices</h3>
        <p>{feeLineProblem('sentence', value.sentence) ? 'Check the sentence to preview it.' : recurringSentence(value, '$950.00 per month')}</p>
        <h4>Itemized alternative</h4>
        <p>{feeFields.slice(1).some(([k]) => feeLineProblem(k, value[k])) ? 'Check the itemized wording to preview it.' : itemizedFees(value, example)}</p>
      </section>
    </div>
    <p className="muted-text">Only applicable charges appear in the itemized list. Keep payment terms when replacing fee lines.</p>
    {invalid && invalid[0] !== 'sentence' && invalid[0] !== key &&
      <button type="button" className="ghost-action" onClick={() => setKey(invalid[0])}>Check {invalid[1]} wording</button>}
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="fee-actions">
      <button type="button" className="primary-action" disabled={!dirty || !!invalid || saving}
        onClick={() => void save()}>{saving ? 'Saving...' : 'Save fee wording'}</button>
      {edit && <button type="button" className="ghost-action" disabled={saving}
        onClick={() => { setEdit(null); setError(''); setNotice('') }}>Discard changes</button>}
      <span role="status">{notice}</span>
    </div>
  </CollapsibleSection>
}
