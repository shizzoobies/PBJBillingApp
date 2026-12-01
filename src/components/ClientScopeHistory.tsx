import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { billingPeriodSentence } from '../../lib/billing-period.js'
import { createProposalRequest, getProposalRequest, listEngagementsRequest, listProposalsRequest } from '../lib/api'
import type { Client, Engagement, Proposal, SubscriptionPlan } from '../lib/types'
import { currency, getBillingPeriodLabel, localDateOnly, MONTH_NAMES, normalizeBillingMonth } from '../lib/utils'
import './ClientScopeHistory.css'

type ScopeHistory = { proposals: Proposal[]; engagements: Engagement[]; unreadProposalIds: Set<string> }
type LoadState = { data: ScopeHistory } | { error: string } | null

const fees = [
  ['monthly', 'Monthly'], ['annual', 'Annual'], ['oneTime', 'One time'],
  ['cleanup', 'Cleanup'], ['software', 'Software'],
] as const

function byRecordedDate<T extends { id: string }>(records: T[], dateOf: (record: T) => string | null) {
  return records.slice().sort((a, b) =>
    (dateOf(a) ?? '9999').localeCompare(dateOf(b) ?? '9999') || a.id.localeCompare(b.id),
  )
}

function dateLabel(stamp: string | null) {
  if (!stamp) return 'Date unavailable'
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(stamp) ? `${stamp}T12:00:00Z` : stamp)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString('en-US', {
    dateStyle: 'medium',
    timeZone: 'America/New_York',
  })
}

function SavedFigures({ lines, totals, paymentTerms }: {
  lines?: Array<{ name: string; cadence: string | null; amount: number; flag?: string | null }> | null
  totals?: Partial<Record<(typeof fees)[number][0], number>> | null
  paymentTerms?: string
}) {
  const visibleFees = fees.filter(([key]) => typeof totals?.[key] === 'number' && totals[key] !== 0)
  return (
    <>
      {lines?.length ? (
        <ul className="client-scope-lines">
          {lines.map((line, index) => (
            <li key={index}>
              <span>{line.name}{line.cadence ? <small> · {line.cadence}</small> : null}</span>
              <span>{line.flag === 'retired' ? 'Retired' : line.flag && line.amount <= 0 ? 'Unpriced' : currency.format(line.amount)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="muted-text">No itemized figures are saved on this record.</p>}
      {visibleFees.length ? (
        <dl className="client-scope-terms">
          {visibleFees.map(([key, label]) => (
            <div key={key}><dt>{label}</dt><dd>{currency.format(totals![key]!)}</dd></div>
          ))}
        </dl>
      ) : null}
      {paymentTerms ? <p>Payment terms: {paymentTerms}</p> : null}
    </>
  )
}

function ProposalEvidence({ proposal }: { proposal: Proposal }) {
  const snapshot = proposal.pricingSnapshot
  return (
    <article className="client-scope-record">
      <h4><Link to={`/proposals/${encodeURIComponent(proposal.id)}`}>Accepted proposal</Link></h4>
      <p className="muted-text">{dateLabel(proposal.acceptedAt)}</p>
      <SavedFigures lines={snapshot?.lines} totals={snapshot?.totals} />
    </article>
  )
}

function EngagementEvidence({ engagement }: { engagement: Engagement }) {
  const kind = { original: 'Original engagement', amendment: 'Amendment', superseding: 'Replacement engagement' }[engagement.kind]
  return (
    <article className="client-scope-record">
      <h4><Link to={`/engagements/${encodeURIComponent(engagement.id)}`}>{engagement.subject || kind}</Link></h4>
      <p className="muted-text">{kind} · {dateLabel(engagement.signedAt)}{engagement.status === 'superseded' ? ' · Superseded' : ''}</p>
      <SavedFigures lines={engagement.figures?.lines} totals={engagement.figures?.totals} paymentTerms={engagement.figures?.paymentTerms} />
    </article>
  )
}

function wasSigned(engagement: Engagement) {
  return engagement.status === 'signed' || (engagement.status === 'superseded' && Boolean(engagement.signedAt))
}

async function loadScopeHistory(clientId: string): Promise<ScopeHistory> {
  const [proposals, engagements] = await Promise.all([
    listProposalsRequest(clientId), listEngagementsRequest({ clientId }),
  ])
  // An older letter can retain the link to a prospect proposal whose client was
  // never backfilled. A signed letter for this client is the evidence for that link.
  const listedIds = new Set(proposals.map((proposal) => proposal.id))
  const missingIds = new Set(engagements.filter(wasSigned).flatMap(({ proposalId }) =>
    proposalId && !listedIds.has(proposalId) ? [proposalId] : [],
  ))
  const unreadProposalIds = new Set<string>()
  const recovered = await Promise.all([...missingIds].map(async (id) => {
    try {
      const proposal = await getProposalRequest(id)
      return proposal.status === 'accepted' && (!proposal.clientId || proposal.clientId === clientId) ? proposal : null
    } catch {
      unreadProposalIds.add(id)
      return null
    }
  }))
  return { proposals: [...proposals, ...recovered.filter((proposal) => proposal !== null)], engagements, unreadProposalIds }
}

function History({ proposals, engagements, unreadProposalIds }: ScopeHistory) {
  const accepted = byRecordedDate(proposals.filter((proposal) => proposal.status === 'accepted'), (proposal) => proposal.acceptedAt)
  const signed = byRecordedDate(engagements.filter(wasSigned), (engagement) => engagement.signedAt)
  const original = signed.find((engagement) => engagement.kind === 'original')
  const initialProposal = original?.proposalId
    ? accepted.find((proposal) => proposal.id === original.proposalId)
    : accepted[0]
  const changes = [
    ...accepted.filter((proposal) => proposal !== initialProposal).map((proposal) =>
      ({ id: `proposal-${proposal.id}`, date: proposal.acceptedAt, evidence: <ProposalEvidence proposal={proposal} /> })),
    ...signed.filter((engagement) => engagement !== original).map((engagement) =>
      ({ id: `engagement-${engagement.id}`, date: engagement.signedAt, evidence: <EngagementEvidence engagement={engagement} /> })),
  ]
  const currentLetter = signed.filter((engagement) =>
    engagement.status === 'signed' && engagement.kind !== 'amendment',
  ).reduce<Engagement | undefined>((latest, engagement) =>
    !latest || (engagement.signedAt ?? '') > (latest.signedAt ?? '') ? engagement : latest,
  undefined)
  const drafts = proposals.filter((proposal) => proposal.status === 'draft')

  return (
    <>
      <section className="panel client-scope-panel">
        <h3>Starting scope</h3>
        <p className="muted-text">Open the linked records for the actual terms. Earlier agreements may be in Signed documents or outside the app.</p>
        <div className="client-scope-columns">
          {initialProposal ? <ProposalEvidence proposal={initialProposal} />
            : <p className="muted-text">{original?.proposalId && unreadProposalIds.has(original.proposalId)
              ? 'The proposal referenced by the original engagement could not be read.'
              : 'No initial accepted proposal is linked here.'}</p>}
          {original ? <EngagementEvidence engagement={original} />
            : <p className="muted-text">No signed original engagement is linked here.</p>}
        </div>
        <Link to="?tab=overview#client-section-documents">Signed documents</Link>
      </section>
      <section className="panel client-scope-panel">
        <h3>Other recorded scope decisions</h3>
        <p className="muted-text">Accepted proposals, signed amendments, and replacement engagements on file. Manual updates to client settings may have no historical record.</p>
        {currentLetter ? (
          <p>Current signed engagement{' '}<Link to={`/engagements/${encodeURIComponent(currentLetter.id)}`}>{currentLetter.subject || 'Open engagement'}</Link></p>
        ) : null}
        {changes.length ? (
          <ul className="client-scope-history">
            {byRecordedDate(changes, (change) => change.date).map((change) => <li key={change.id}>{change.evidence}</li>)}
          </ul>
        ) : <p className="muted-text">No other accepted or signed changes are linked here.</p>}
      </section>
      {drafts.length ? (
        <section className="panel client-scope-panel">
          <h3>Draft proposals</h3>
          <ul className="client-scope-history">
            {drafts.map((draft) => (
              <li key={draft.id}><Link to={`/proposals/${encodeURIComponent(draft.id)}`}>{draft.prospect.company || 'Untitled draft'}</Link> · {dateLabel(draft.updatedAt ?? draft.createdAt)}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

function CurrentSettings({ client, plans }: { client: Client; plans: SubscriptionPlan[] }) {
  const planIds = client.planIds?.length ? client.planIds : client.planId ? [client.planId] : []
  const names = planIds.map((id) => plans.find((plan) => plan.id === id)?.name ?? 'Unavailable service')
  const isMonthly = client.billingMode === 'subscription'
  const isAnnual = client.billingMode === 'annual'
  const isHourly = client.billingMode === 'hourly'
  let billing = 'Hourly'
  if (isMonthly) {
    billing = client.monthlyRate == null ? 'Monthly rate not set' : `${currency.format(client.monthlyRate)} monthly`
  } else if (isAnnual) {
    billing = client.annualRate == null ? 'Annual fee not set' : `${currency.format(client.annualRate)} annually`
  }
  return (
    <section className="panel client-scope-panel">
      <h3>Current client settings</h3>
      <dl className="client-scope-terms">
        <div><dt>Plans and services</dt><dd>{names.length ? names.join(', ') : 'None selected'}</dd></div>
        <div><dt>Billing</dt><dd>{billing}</dd></div>
        {isAnnual ? <div><dt>Billing month</dt><dd>{MONTH_NAMES[normalizeBillingMonth(client.annualBillingMonth)]}</dd></div> : null}
        {isMonthly || isAnnual ? <div><dt>Service package</dt><dd>{client.monthlyServiceTier || 'Generic (no package)'}</dd></div> : null}
        {isHourly ? (
          <div>
            <dt>Base hourly rates</dt>
            <dd>{client.hourlyRatePeriod ? getBillingPeriodLabel(client.hourlyRatePeriod) : 'Current rates'}</dd>
          </div>
        ) : null}
        <div><dt>Payment terms</dt><dd>{client.paymentTerms || 'No custom terms set'}</dd></div>
        {isMonthly && !client.billToClientId && !client.isBillingMaster && (client.billingPeriodMonths ?? 1) > 1 ? (
          <div><dt>Invoice cadence</dt><dd>{billingPeriodSentence({ months: client.billingPeriodMonths, anchor: client.periodAnchorMonth, today: localDateOnly() })}</dd></div>
        ) : null}
      </dl>
      {isHourly
        ? <Link to="?tab=billing#client-section-hourly-rates">View hourly rates, rate agreements, and rate month history</Link>
        : <Link to="?tab=billing">Open billing settings</Link>}
    </section>
  )
}

export function ClientScopeHistory({ client, plans }: { client: Client; plans: SubscriptionPlan[] }) {
  const navigate = useNavigate()
  const [result, setResult] = useState<LoadState>(null)
  const [attempt, setAttempt] = useState(0)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')

  useEffect(() => {
    let active = true
    loadScopeHistory(client.id).then(
      (data) => {
        if (active) setResult({ data })
      },
      () => {
        if (active) setResult({ error: 'Could not load the proposal and engagement history.' })
      },
    )
    return () => { active = false }
  }, [client.id, attempt])

  async function startRequote() {
    setCreating(true)
    setCreateError('')
    try {
      const draft = await createProposalRequest({ clientId: client.id, prospect: { company: client.name } })
      navigate(`/proposals/${encodeURIComponent(draft.id)}`)
    } catch {
      setCreateError('Could not start the draft. Check Draft proposals before trying again.')
      setCreating(false)
    }
  }

  return (
    <div className="client-scope">
      <div className="section-heading">
        <h2>Scope and requote for {client.name}</h2>
        <button type="button" className="primary-action" disabled={creating} onClick={startRequote}>
          {creating ? 'Starting draft…' : 'Start a draft requote'}
        </button>
      </div>
      {createError ? <p role="alert" className="auth-error">{createError}</p> : null}
      <CurrentSettings client={client} plans={plans} />
      {!result ? <p role="status">Loading scope history…</p> : null}
      {result && 'error' in result ? (
        <div className="panel">
          <p role="alert" className="auth-error">{result.error}</p>
          <button type="button" className="secondary-action" onClick={() => { setResult(null); setAttempt(attempt + 1) }}>Try again</button>
        </div>
      ) : null}
      {result && 'data' in result ? <History {...result.data} /> : null}
    </div>
  )
}
