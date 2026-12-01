import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanProposalProspect } from '../../lib/proposal-pricing.js'
import { ClientScopeHistory } from '../components/ClientScopeHistory'
import { createProposalRequest, listEngagementsRequest, listProposalsRequest } from '../lib/api'
import type { Client, Engagement, Proposal, SubscriptionPlan } from '../lib/types'

vi.mock('../lib/api', () => ({
  createProposalRequest: vi.fn(),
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

function openScope() {
  return render(
    <MemoryRouter initialEntries={['/clients/client-example?tab=scope']}>
      <Routes>
        <Route path="/clients/:clientId" element={<ClientScopeHistory client={client} plans={[plan]} />} />
        <Route path="/proposals/draft-example" element={<h1>Draft editor</h1>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('client scope history', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(listProposalsRequest).mockResolvedValue([])
    vi.mocked(listEngagementsRequest).mockResolvedValue([])
  })

  it('shows current settings even when this client has no linked evidence', async () => {
    openScope()
    expect(screen.getByText('Monthly bookkeeping')).toBeVisible()
    expect(screen.getByText('$275.00 monthly')).toBeVisible()
    expect(screen.getByText('Net 15')).toBeVisible()
    expect(await screen.findByText('No initial accepted proposal is linked here.')).toBeVisible()
    expect(screen.getByText('No signed original engagement is linked here.')).toBeVisible()
    expect(listProposalsRequest).toHaveBeenCalledWith(client.id)
    expect(listEngagementsRequest).toHaveBeenCalledWith({ clientId: client.id })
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

  it('starts a draft linked to the current client', async () => {
    vi.mocked(createProposalRequest).mockResolvedValue(proposal({}))
    openScope()
    fireEvent.click(screen.getByRole('button', { name: 'Start a draft requote' }))
    expect(createProposalRequest).toHaveBeenCalledWith({ clientId: client.id, prospect: { company: client.name } })
    expect(await screen.findByRole('heading', { name: 'Draft editor' })).toBeVisible()
  })
})
