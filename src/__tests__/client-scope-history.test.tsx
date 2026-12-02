import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanProposalProspect } from '../../lib/proposal-pricing.js'
import { ClientScopeHistory } from '../components/ClientScopeHistory'
import { createProposalRequest, getProposalRequest, listEngagementsRequest, listProposalsRequest,
  getClientScopeBaselineRequest, saveClientScopeBaselineRequest, startClientRequoteRequest } from '../lib/api'
import type { Client, Engagement, Proposal, SubscriptionPlan } from '../lib/types'

vi.mock('../lib/api', () => ({
  getClientScopeBaselineRequest: vi.fn(),
  saveClientScopeBaselineRequest: vi.fn(),
  startClientRequoteRequest: vi.fn(),
  createProposalRequest: vi.fn(),
  getProposalRequest: vi.fn(),
  listEngagementsRequest: vi.fn(),
  listProposalsRequest: vi.fn(),
}))

const client = {
  id: 'client-example', name: 'Example Studio', planIds: ['plan-1'], contactIds: [],
  contact: '', hourlyRate: 0, billingMode: 'subscription', monthlyRate: 275, paymentTerms: 'Net 15',
} satisfies Client
const plan: SubscriptionPlan = { id: 'plan-1', name: 'Monthly bookkeeping', notes: '' }

function proposal(overrides: Partial<Proposal>): Proposal {
  return {
    id: 'draft-example', status: 'draft', clientId: client.id,
    prospect: cleanProposalProspect({ company: client.name }), inputs: {}, selections: [],
    pricingSnapshot: null, letter: null, letterAt: null, messages: [], emailLog: [],
    sentAt: null, acceptedAt: null, declinedAt: null, declineNote: null, copiedFromId: null,
    createdBy: null, createdAt: '2025-12-01', updatedAt: null, ...overrides,
  }
}

function openScope(currentClient: Client = client) {
  return render(
    <MemoryRouter initialEntries={['/clients/client-example?tab=scope']}>
      <Routes>
        <Route path="/clients/:clientId" element={<ClientScopeHistory client={currentClient} plans={[plan]} />} />
        <Route path="/proposals/draft-example" element={<h1>Draft editor</h1>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('client scope history', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getClientScopeBaselineRequest).mockResolvedValue(null)
    vi.mocked(listProposalsRequest).mockResolvedValue([])
    vi.mocked(listEngagementsRequest).mockResolvedValue([])
  })

  it('shows current settings even when this client has no linked evidence', async () => {
    openScope()
    expect(screen.getByRole('heading', { name: 'Scope and requote for Example Studio' })).toBeVisible()
    expect(screen.getByText('Monthly bookkeeping')).toBeVisible()
    expect(screen.getByText('$275.00 monthly')).toBeVisible()
    expect(screen.getByText('Net 15')).toBeVisible()
    expect(await screen.findByText('No initial accepted proposal is linked here.')).toBeVisible()
    expect(screen.getByText('No signed original engagement is linked here.')).toBeVisible()
    expect(listProposalsRequest).toHaveBeenCalledWith(client.id)
    expect(listEngagementsRequest).toHaveBeenCalledWith({ clientId: client.id })
  })

  it.each([
    [1, 'January', undefined, 'Annual fee not set'],
    [12, 'December', 0, '$0.00 annually'],
  ] as const)('shows annual billing month %i, service package, and the saved fee', (annualBillingMonth, month, annualRate, fee) => {
    openScope({ ...client, billingMode: 'annual', annualBillingMonth, annualRate, monthlyServiceTier: 'The Classic' })
    expect(screen.getByText(month, { exact: true })).toBeVisible()
    expect(screen.getByText(fee, { exact: true })).toBeVisible()
    expect(screen.getByText('The Classic', { exact: true })).toBeVisible()
  })

  it.each([
    [undefined, 'Monthly rate not set'],
    [0, '$0.00 monthly'],
  ] as const)('distinguishes a missing monthly rate from a saved zero', (monthlyRate, label) => {
    openScope({ ...client, monthlyRate })
    expect(screen.getByText(label, { exact: true })).toBeVisible()
  })

  it('shows the base rate month and links to the saved hourly agreements and change history', () => {
    openScope({ ...client, billingMode: 'hourly', hourlyRatePeriod: '2026-04' })
    expect(screen.getByText('April 2026')).toBeVisible()
    expect(screen.getByRole('link', { name: 'View hourly rates, rate agreements, and rate month history' }))
      .toHaveAttribute('href', '/clients/client-example?tab=billing#client-section-hourly-rates')
  })

  it('retains superseded signed evidence and separates later scope changes and drafts', async () => {
    vi.mocked(listProposalsRequest).mockResolvedValue([
      proposal({ id: 'original-offer', status: 'accepted', acceptedAt: '2025-12-15' }),
      proposal({ id: 'newer-offer', status: 'accepted', acceptedAt: '2026-10-01' }),
      proposal({}),
    ])
    vi.mocked(listEngagementsRequest).mockResolvedValue([
      { id: 'letter-one', kind: 'original', status: 'superseded', signedAt: '2025-12-30',
        subject: 'Original agreement', proposalId: 'original-offer',
        figures: { totals: { monthly: 220 }, paymentTerms: 'Net 30' } },
      { id: 'change-one', kind: 'amendment', status: 'signed', signedAt: '2026-02-01', subject: 'Added payroll',
        figures: { lines: [{ name: 'Payroll', cadence: 'monthly', amount: 55 }] } },
      { id: 'replacement', kind: 'superseding', status: 'signed', signedAt: '2026-10-10', subject: 'Replacement agreement' },
      { id: 'void-one', kind: 'amendment', status: 'void', signedAt: '2026-04-01', subject: 'Void record' },
    ] as Engagement[])
    openScope()
    const beginning = (await screen.findByRole('heading', { name: 'Starting scope' })).closest('section')!
    expect(within(beginning).getByRole('link', { name: 'Accepted proposal' })).toHaveAttribute('href', '/proposals/original-offer')
    expect(within(beginning).getByText('Payment terms: Net 30')).toBeVisible()
    expect(within(beginning).getByText('$220.00')).toBeVisible()
    const changes = screen.getByRole('heading', { name: 'Other recorded scope decisions' }).closest('section')!
    expect(within(changes).getByRole('link', { name: 'Added payroll' })).toHaveAttribute('href', '/engagements/change-one')
    expect(within(changes).getByRole('link', { name: 'Accepted proposal' })).toHaveAttribute('href', '/proposals/newer-offer')
    expect(within(changes).queryByText('Void record')).toBeNull()
    expect(screen.getByRole('link', { name: client.name })).toHaveAttribute('href', '/proposals/draft-example')
  })

  it('does not present a failed history request as missing evidence and can retry', async () => {
    vi.mocked(listEngagementsRequest).mockRejectedValueOnce(new Error('offline'))
    openScope()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load')
    expect(screen.queryByText('No initial accepted proposal is linked here.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(await screen.findByText('No initial accepted proposal is linked here.')).toBeVisible()
  })

  it('recovers a prospect proposal referenced by a signed agreement even without a direct client link', async () => {
    vi.mocked(listEngagementsRequest).mockResolvedValue([
      { id: 'original', kind: 'original', status: 'signed', signedAt: '2025-12-30',
        subject: 'Original agreement', proposalId: 'accepted-prospect', figures: {} },
      { id: 'draft', kind: 'superseding', status: 'draft', proposalId: 'draft-prospect', figures: {} },
    ] as Engagement[])
    vi.mocked(getProposalRequest).mockResolvedValue(proposal({
      id: 'accepted-prospect', status: 'accepted', clientId: null, acceptedAt: '2025-12-15',
    }))
    openScope()
    expect(await screen.findByRole('link', { name: 'Accepted proposal' })).toHaveAttribute('href', '/proposals/accepted-prospect')
    expect(getProposalRequest).toHaveBeenCalledExactlyOnceWith('accepted-prospect')
  })

  it('excludes a referenced proposal that belongs to a different client', async () => {
    vi.mocked(listEngagementsRequest).mockResolvedValue([
      { id: 'original', kind: 'original', status: 'signed', signedAt: '2025-12-30',
        subject: 'Original agreement', proposalId: 'accepted-other', figures: {} },
    ] as Engagement[])
    vi.mocked(getProposalRequest).mockResolvedValue(proposal({
      id: 'accepted-other', status: 'accepted', clientId: 'client-other', acceptedAt: '2025-12-15',
    }))
    openScope()
    expect(await screen.findByText('No initial accepted proposal is linked here.')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Accepted proposal' })).not.toBeInTheDocument()
  })

  it('preserves hand-priced flagged figures and identifies unpriced and retired selections', async () => {
    vi.mocked(listEngagementsRequest).mockResolvedValue([
      { id: 'original', kind: 'original', status: 'signed', signedAt: '2025-12-30',
        subject: 'Original agreement', proposalId: null, figures: { lines: [
          { name: 'Payroll', cadence: 'monthly', flag: 'needs-count', amount: 75 },
          { name: 'Advisory', cadence: 'monthly', flag: 'no-rate', amount: 0 },
          { name: 'Old reporting package', cadence: 'monthly', flag: 'retired', amount: 0 },
        ] } },
    ] as Engagement[])
    openScope()
    expect(await screen.findByText('$75.00')).toBeVisible()
    expect(screen.getByText('Unpriced')).toBeVisible()
    expect(screen.getByText('Retired')).toBeVisible()
  })

  it('distinguishes no-charge software from unpriced zero service fees in the recorded original', async () => {
    const row = { serviceId: 'scope:1', name: 'Reporting', group: 'Monthly' as const, cadence: null, amount: 0, flag: null, tier: null }
    vi.mocked(getClientScopeBaselineRequest).mockResolvedValue({ id: 'baseline', recordedAt: '2026-12-02', proposalDate: null,
      lines: [row, { ...row, serviceId: 'scope:2', group: 'Software', name: 'Bill Pay Basic' }] })
    openScope()
    expect(await screen.findByText(/Reporting · Monthly · Unpriced/)).toBeVisible()
    expect(screen.getByText(/Bill Pay Basic · Software · No charge/)).toBeVisible()
  })

  it('enters a legacy original even with a later accepted proposal and starts a draft from its stable source', async () => {
    const row = { serviceId: 'scope:1', name: 'Books', group: 'Monthly' as const, cadence: null, amount: 125, flag: null, tier: null }
    const baseline = { id: 'original-id', proposalDate: null, recordedAt: '2026-12-02', lines: [row] }
    vi.mocked(listProposalsRequest).mockResolvedValue([proposal({ id: 'later', status: 'accepted', acceptedAt: '2025-01-01' })])
    vi.mocked(saveClientScopeBaselineRequest).mockResolvedValue(baseline)
    vi.mocked(startClientRequoteRequest).mockResolvedValue(proposal({}))
    openScope()
    fireEvent.click(await screen.findByRole('button', { name: 'Enter an earlier original proposal' }))
    fireEvent.change(screen.getByLabelText('Service name'), { target: { value: 'Books' } })
    fireEvent.change(screen.getByLabelText('Fee amount'), { target: { value: '125' } })
    fireEvent.submit(screen.getByRole('button', { name: 'Save original proposal' }).closest('form')!)
    expect(await screen.findByRole('heading', { name: 'Manually entered original proposal' })).toBeVisible()
    expect(saveClientScopeBaselineRequest).toHaveBeenCalledWith(client.id, { proposalDate: null,
      lines: [{ name: 'Books', amount: 125, group: 'Monthly', cadence: null }] })
    const changes = screen.getByRole('heading', { name: 'Other recorded scope decisions' }).closest('section')!
    expect(within(changes).getByRole('link', { name: 'Accepted proposal' })).toHaveAttribute('href', '/proposals/later')
    fireEvent.click(screen.getByRole('button', { name: 'Start a draft requote' }))
    expect(startClientRequoteRequest).toHaveBeenCalledWith(client.id, baseline.id, expect.any(String))
    expect(await screen.findByRole('heading', { name: 'Draft editor' })).toBeVisible()
  })

  it('starts a draft linked to the current client', async () => {
    vi.mocked(createProposalRequest).mockResolvedValue(proposal({}))
    openScope()
    fireEvent.click(await screen.findByRole('button', { name: 'Start a blank proposal' }))
    expect(createProposalRequest).toHaveBeenCalledWith({ clientId: client.id, prospect: { company: client.name } })
    expect(await screen.findByRole('heading', { name: 'Draft editor' })).toBeVisible()
  })
})
