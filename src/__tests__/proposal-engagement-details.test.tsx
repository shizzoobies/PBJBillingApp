import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanProposalProspect, defaultProposalPricing } from '../../lib/proposal-pricing.js'
import { ProposalEngagementDetails } from '../components/ProposalEngagementDetails'
import { originalSide } from '../lib/scopeComparisons'
import type { ProposalPatchBuilder } from '../lib/proposals'
import type { Client, Proposal } from '../lib/types'

vi.mock('../components/EngagementTermsPreview', () => ({
  EngagementTermsPreview: ({ details }: { details: unknown }) => <output data-testid="preview">{JSON.stringify(details)}</output>,
}))

const proposal: Proposal = {
  id: 'proposal-1', clientId: null, createdBy: null, createdAt: '2026-01-01', updatedAt: null,
  letter: null, letterAt: null, messages: [], emailLog: [], sentAt: null, acceptedAt: null,
  declinedAt: null, declineNote: null, copiedFromId: null,
  status: 'draft', prospect: cleanProposalProspect({ company: 'Example' }),
  inputs: {}, selections: [], pricingSnapshot: null,
}
const preview = () => JSON.parse(screen.getByTestId('preview').textContent ?? '{}')
const toggle = () => fireEvent.click(screen.getByRole('button', { name: /Engagement details/ }))
const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })
const save = () => fireEvent.click(screen.getByText('Save engagement details'))

function mount(value = proposal) {
  const props = {
    proposal: value, pricing: defaultProposalPricing(), busy: false, saveError: '',
    onSave: vi.fn<(build: ProposalPatchBuilder, confirmed: () => void) => void>(),
    onDirtyChange: vi.fn(),
  }
  const { rerender } = render(<ProposalEngagementDetails {...props} />)
  toggle()
  return { ...props, rerender }
}

afterEach(cleanup)
describe('Proposal engagement details', () => {
  it('previews partial edits, preserves zero counts and queues a prospect-only patch against the latest contact', () => {
    const { onDirtyChange, onSave, rerender, ...props } = mount()
    fill('Transaction frequency', 'daily')
    fill('Tracking', 'both')
    fill('Checking accounts', '2')
    fill('Loan accounts', '0')
    fill('Start month', '2025-01')
    fill('End month', '2026-02')
    fill('Tax year', '2025')
    fill('Bookkeeper', '80.25')
    fill('Report names (one per line)', 'Balance sheet\nProfit and loss')
    const details = {
      transactionFrequency: 'daily', tracking: 'both', checkingAccounts: 2, loanAccounts: 0,
      cleanupStart: '2025-01', cleanupEnd: '2026-02', taxYear: 2025, adHocBookkeeper: 80.25,
      reports: ['Balance sheet', 'Profit and loss'],
    }
    expect(preview()).toEqual(details)
    expect(onSave).not.toHaveBeenCalled()
    toggle()
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    toggle()
    save()
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
    const [build, confirm] = onSave.mock.calls[0]
    const prospect = { ...proposal.prospect, company: 'Updated name' }
    const patch = build({ ...proposal, prospect })
    expect(patch).toEqual({ prospect: { engagementDetails: details } })
    rerender(<ProposalEngagementDetails {...props} onSave={onSave} onDirtyChange={onDirtyChange} saveError="Retry" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Retry')
    expect(preview()).toEqual(details)
    rerender(<ProposalEngagementDetails {...props} onSave={onSave} onDirtyChange={onDirtyChange} proposal={{ ...proposal, prospect: { ...prospect, ...patch.prospect } }} />)
    act(() => confirm())
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)
    expect(screen.getByText('Save engagement details')).toBeDisabled()
    expect(preview()).toEqual(details)
  })

  it('rejects invalid values instead of silently dropping them and discards only unsaved changes', () => {
    const { onSave, onDirtyChange } = mount({ ...proposal, prospect: { ...proposal.prospect, engagementDetails: { savingsAccounts: 3 } } })
    for (const [label, invalid] of [
      ['Savings accounts', '-1'], ['Tax year', '25'], ['Accountant', '0.001'],
      ['Report names (one per line)', 'Revenue\nRevenue'], ['Report names (one per line)', '{{fee}}'],
    ]) {
      fill(label, invalid)
      save()
      expect(screen.getByRole('alert')).toBeTruthy()
      expect(onSave).not.toHaveBeenCalled()
      fireEvent.click(screen.getByText('Discard edits'))
      expect(preview()).toEqual({ savingsAccounts: 3 })
      expect(onDirtyChange).toHaveBeenLastCalledWith(false)
    }
    fill('Savings accounts', '')
    save()
    expect(onSave.mock.calls[0][0](proposal).prospect?.engagementDetails).toEqual({})
  })

  it('requires an explicit choice, keeps selections through filtering, and supports removing every service', () => {
    mount()
    fireEvent.click(screen.getByText('Additional services (0 selected)'))
    expect(preview()).toEqual({})
    fireEvent.click(screen.getByLabelText('Contact vendors'))
    fill('Search additional services', 'invoices')
    expect(screen.queryByLabelText('Contact vendors')).toBeNull()
    fireEvent.click(screen.getByLabelText('Prepare invoices'))
    expect(preview().additionalServiceIds).toEqual(['ap-contact-vendors', 'ar-prepare-invoices'])
    fireEvent.click(screen.getByText('Clear all choices'))
    expect(preview()).toEqual({})
  })

  it('keeps sent proposals read-only and excludes engagement details from scope comparison contact fields', () => {
    const sent = { ...proposal, status: 'sent' as const, prospect: { ...proposal.prospect, engagementDetails: { tracking: 'none' as const } } }
    mount(sent)
    expect(screen.queryByText('Save engagement details')).toBeNull()
    expect(preview()).toEqual({ tracking: 'none' })
    const side = originalSide({ name: 'Example' } as Client, null, sent)
    expect(side.prospect).toEqual(proposal.prospect)
    expect(sent.prospect.engagementDetails.tracking).toBe('none')
  })
})
