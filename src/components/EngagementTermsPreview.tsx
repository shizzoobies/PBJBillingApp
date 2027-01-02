import type { Proposal, ProposalPricing } from '../lib/types'
import { snapshotAdditionalServices, type EngagementDetails } from '../../lib/engagement-details.js'
import { summarizeEngagement } from '../../lib/engagement-summary.js'
import './EngagementTerms.css'

const blocks = [
  ['bookkeeping_scope', 'Bookkeeping'],
  ['cleanup_scope', 'Clean-up'],
  ['payroll_scope', 'Payroll'],
  ['fee_breakdown', 'Fees and payment'],
  ['additional_services', 'Optional work'],
]

export function EngagementTermsPreview({ proposal, pricing, details }: {
  proposal: Proposal
  pricing: ProposalPricing
  details: EngagementDetails
}) {
  const snapshot = proposal.pricingSnapshot
  if (!snapshot?.lines.length) return <p>Price the proposal to preview its letter terms.</p>
  const selected = new Map(proposal.selections.map(line => [line.serviceId, line]))
  const { values, warnings } = summarizeEngagement({
    ...snapshot, feeWording: pricing.feeWording, inputs: proposal.inputs, engagementDetails: details,
    additionalServices: snapshotAdditionalServices(details.additionalServiceIds ?? [], pricing.services),
    lines: snapshot.lines.map(line => {
      const entry = selected.get(line.serviceId ?? '')
      return { ...line, payrollRun: entry?.payrollRun, includeBonus: entry?.includeBonus }
    }),
  })
  return (
    <section className="engagement-terms" aria-label="Proposed letter wording">
      <h3>Proposed letter wording</h3>
      <p>Based on the saved estimate and the details above. Only fields used in your engagement sections appear in the letter. Set the retainer on the draft.</p>
      {warnings.length > 0 && (
        <div className="engagement-caution">
          <strong>Check before accepting</strong>
          <ul>{warnings.map(item => <li key={item}>{item}</li>)}</ul>
        </div>
      )}
      {blocks.map(([key, label]) => values[key] && (
        <div className="engagement-term" key={key}>
          <h4>{label}</h4>
          <p>{values[key]}</p>
        </div>
      ))}
    </section>
  )
}
