import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { originalSide, compareServices, feeTotal } from '../lib/scopeComparisons'
import { cleanProposalProspect, defaultProposalPricing } from '../../lib/proposal-pricing.js'
import { ClientScopeHistory } from '../components/ClientScopeHistory'
import { clientComparisons, fetchFirmSettings, createProposalRequest, getProposalRequest, listEngagementsRequest, listProposalsRequest,
  getClientScopeBaselineRequest, saveClientScopeBaselineRequest, startClientRequoteRequest } from '../lib/api'
import type { Client, Engagement, Proposal, SubscriptionPlan } from '../lib/types'

vi.mock('../lib/api', () => ({
  clientComparisons: vi.fn(),
  fetchFirmSettings: vi.fn(),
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
    vi.mocked(fetchFirmSettings).mockResolvedValue({} as Awaited<ReturnType<typeof fetchFirmSettings>>)
    vi.mocked(clientComparisons).mockImplementation(async (clientId, input) =>
      input ? [{ ...input, clientId, actorId: 'owner', createdAt: '2026-12-20' }] : [])
    vi.mocked(getClientScopeBaselineRequest).mockResolvedValue(null)
    vi.mocked(listProposalsRequest).mockResolvedValue([])
    vi.mocked(listEngagementsRequest).mockResolvedValue([])
  })

  it('shows current settings even when this client has no linked evidence', async () => {
    openScope()
    expect(screen.getByRole('heading', { name: 'Scope review for Example Studio' })).toBeVisible()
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

  it('requires an agreed frequency and never treats a unit price as an agreed total', async () => {
    const accepted = proposal({ status: 'accepted', acceptedAt: '2025-01-01T01:00:00Z',
      selections: [{ serviceId: 'old-form', quantity: 3, flatAmount: 50 }] })
    const side = originalSide(client, null, accepted)
    expect(side.date).toBe('2024-12-31')
    expect(side.lines[0]).toMatchObject({ amount: null, frequency: '' })
    vi.mocked(listProposalsRequest).mockResolvedValue([accepted])
    openScope()
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }))
    expect(screen.getByLabelText('Fee type')).toBeInvalid()
    expect(screen.getByLabelText('Original fee for old-form')).toHaveValue(null)
  })

  it('shows a catalog tier switch as one change and keeps unknown fees out of totals', () => {
    const { services } = defaultProposalPricing()
    const choices = services.filter(s => s.group === 'Monthly' && s.name === 'Monthly transactions')
    expect(choices.length).toBeGreaterThan(1)
    const makeSide = (serviceId: string, quantity: number) => ({
      ...originalSide(client), selections: [{ serviceId, quantity }],
      lines: [{ serviceId, name: 'Books (' + (serviceId === choices[0].id ? 'Basic' : 'Classes') + ')', frequency: 'Monthly' as const, amount: 0 }],
    })
    const a = makeSide(choices[0].id, 1)
    const b = makeSide(choices[1].id, 1)
    expect(compareServices(a, b).map(r => r.status)).toEqual(['Changed'])
    expect(compareServices(a, makeSide(choices[0].id, 2))[0].status).toBe('Changed')
    expect(compareServices(a, a)[0].status).toBe('Unchanged')
    expect(feeTotal(a.lines, 'Monthly')).toBe(0)
    expect(feeTotal([...a.lines, { ...b.lines[0], amount: null }], 'Monthly')).toBeNull()
  })

  it('uses catalog estimates on the first copy without carrying a historical override', async () => {
    const serviceId = 'monthly-monthly-transactions-basic'
    const accepted = proposal({ status: 'accepted', acceptedAt: '2025-01-01',
      selections: [{ serviceId, override: 40.96 }] })
    vi.mocked(listProposalsRequest).mockResolvedValue([accepted])
    openScope()
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }))
    fireEvent.change(screen.getByLabelText('Fee type'), { target: { value: 'Monthly' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enter current work' }))
    fireEvent.change(screen.getByLabelText('Current monthly transactions'), { target: { value: '200' } })
    expect(screen.getByLabelText(/Override for/)).toHaveValue(null)
    fireEvent.click(screen.getByRole('button', { name: 'Compare changes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save comparison' }))
    await screen.findByRole('button', { name: 'Update comparison' })
    const input = vi.mocked(clientComparisons).mock.calls.at(-1)?.[1]
    expect(input?.original.selections[0].override).toBe(40.96)
    expect(input?.current.lines[0].amount).toBeGreaterThan(40.96)
  })

  it('adds missing counts to a copy of a legacy original without changing its source', async () => {
    const line = { serviceId: 'scope:1', name: 'Books', group: 'Monthly' as const, cadence: null, amount: 40.96, flag: null, tier: null }
    const baseline = { id: 'original-id', proposalDate: null, recordedAt: '2026-12-02', lines: [line] }
    vi.mocked(getClientScopeBaselineRequest).mockResolvedValue(baseline)
    vi.mocked(listProposalsRequest).mockResolvedValue([proposal({ id: 'later', status: 'accepted', acceptedAt: '2025-01-01' })])
    openScope()
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }))
    expect(screen.getByLabelText('Service name')).toHaveValue('Books')
    fireEvent.change(screen.getByLabelText('Original monthly transactions'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enter current work' }))
    expect(screen.getByLabelText('Current monthly transactions')).toHaveValue(null)
    fireEvent.change(screen.getByLabelText('Current monthly transactions'), { target: { value: '140' } })
    fireEvent.click(screen.getByRole('button', { name: 'Compare changes' }))
    expect(screen.getByText('+40%')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Save comparison' }))
    expect(await screen.findByRole('button', { name: 'Update comparison' })).toBeVisible()
    expect(clientComparisons).toHaveBeenLastCalledWith(client.id, expect.objectContaining({
      previousId: null, sourceId: baseline.id,
      original: expect.objectContaining({ inputs: { transactions: 100 } }),
      current: expect.objectContaining({ inputs: { transactions: 140 } }),
    }))
    expect(saveClientScopeBaselineRequest).not.toHaveBeenCalled()
    expect(startClientRequoteRequest).not.toHaveBeenCalled()
    expect(createProposalRequest).not.toHaveBeenCalled()
    expect(screen.queryByText('Draft editor')).toBeNull()
  })

  it('retains the manual original and retries the same version after an unconfirmed save', async () => {
    openScope()
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }))
    fireEvent.change(screen.getByLabelText('Original monthly transactions'), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enter current work' }))
    fireEvent.change(screen.getByLabelText('Current monthly transactions'), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Compare changes' }))
    expect(screen.getByText('+12')).toBeVisible()
    expect(screen.queryByText(/Infinity|NaN/)).toBeNull()
    vi.mocked(clientComparisons).mockRejectedValueOnce(new Error('timeout'))
    fireEvent.click(screen.getByRole('button', { name: 'Save comparison' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Save could not be confirmed')
    const prior = vi.mocked(clientComparisons).mock.lastCall?.[1]
    fireEvent.click(screen.getByRole('button', { name: 'Save comparison' }))
    await screen.findByRole('button', { name: 'Update comparison' })
    expect(clientComparisons).toHaveBeenLastCalledWith(client.id, prior)
    expect(prior?.sourceId).toBeNull()
    expect(prior?.original.inputs.transactions).toBe(0)
    expect(createProposalRequest).not.toHaveBeenCalled()
  })

  it('selects the confirmed version when a retry also returns a newer save', async () => {
    openScope()
    fireEvent.click(await screen.findByRole('button', { name: 'Start comparison' }))
    fireEvent.change(screen.getByLabelText('Original monthly transactions'), { target: { value: '40' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enter current work' }))
    fireEvent.click(screen.getByRole('button', { name: 'Compare changes' }))
    vi.mocked(clientComparisons).mockImplementationOnce(async (clientId, input) => {
      const mine = { ...input!, clientId, actorId: 'owner', createdAt: '2026-12-20', note: 'My saved version' }
      return [{ ...mine, id: 'newer', previousId: mine.id, note: 'Another owner' }, mine]
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save comparison' }))
    expect(await screen.findByText('My saved version')).toBeVisible()
    expect(screen.getByText(/newer version also exists/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Update comparison' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Saved versions'), { target: { value: 'newer' } })
    expect(screen.getByText('Another owner')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Update comparison' })).toBeVisible()
  })

  it('shows a saved history error instead of silently offering an empty original', async () => {
    vi.mocked(clientComparisons).mockRejectedValueOnce(new Error('offline'))
    openScope()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the saved comparisons')
    expect(screen.queryByRole('button', { name: 'Start comparison' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry comparison' }))
    expect(await screen.findByRole('button', { name: 'Start comparison' })).toBeEnabled()
  })
})
