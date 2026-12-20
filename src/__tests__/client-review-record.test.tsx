import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ClientReviewRecord } from '../components/ClientReviewRecord'
import { getClientScopeReview, saveClientScopeReview } from '../lib/api'
import { ApiError, type ClientScopeReview } from '../lib/types'

vi.mock('../lib/api', () => ({
  getClientScopeReview: vi.fn(),
  saveClientScopeReview: vi.fn(),
}))

const review = (overrides: Partial<ClientScopeReview> = {}): ClientScopeReview => ({
  serviceStart: '2025-08-11', recordedStart: '2025-08-11', dueYear: 2026, history: [], ...overrides,
})

describe('private client review record', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getClientScopeReview).mockResolvedValue(review())
  })

  it('shows the recorded start source and supports setting a date when no record exists', async () => {
    vi.mocked(getClientScopeReview).mockResolvedValueOnce(review({ serviceStart: null, recordedStart: null, dueYear: null }))
    vi.mocked(saveClientScopeReview).mockResolvedValueOnce(review({
      serviceStart: '2024-04-14',
      recordedStart: null,
      history: [{ id: 'start', kind: 'start', serviceStart: '2024-04-14', year: null, note: '', actorId: 'owner', createdAt: '2026-10-01T12:00:00Z' }],
    }))
    render(<ClientReviewRecord clientId="client-1" />)
    expect(await screen.findByText('No service start date is on file. Set one to track annual reviews.')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Service start date'), { target: { value: '2024-04-14' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save service start' }))
    expect(saveClientScopeReview).toHaveBeenCalledWith('client-1', {
      id: expect.any(String), kind: 'start', serviceStart: '2024-04-14', previousStart: null,
    })
    expect(await screen.findByText('Set by an owner.')).toBeVisible()
  })

  it('shows a work date as a reference and requires an owner to enter the signing date', async () => {
    vi.mocked(getClientScopeReview).mockResolvedValueOnce(review({
      serviceStart: null, recordedStart: null, suggestedStart: '2026-01-08', dueYear: null,
    }))
    vi.mocked(saveClientScopeReview).mockResolvedValueOnce(review({ serviceStart: '2025-12-20' }))
    render(<ClientReviewRecord clientId="client-1" />)
    expect(await screen.findByText('Jan 8, 2026')).toBeVisible()
    const field = screen.getByLabelText('Service start date')
    const save = screen.getByRole('button', { name: 'Save service start' })
    expect(field).toHaveValue('')
    expect(save).toBeDisabled()
    fireEvent.change(field, { target: { value: '2025-12-20' } })
    fireEvent.click(save)
    expect(saveClientScopeReview).toHaveBeenCalledWith('client-1', {
      id: expect.any(String), kind: 'start', previousStart: null, serviceStart: '2025-12-20',
    })
    await screen.findByText('Service start saved.')
  })

  it('preserves a date draft across a conflict and uses the refreshed effective date on retry', async () => {
    vi.mocked(getClientScopeReview).mockResolvedValueOnce(review()).mockResolvedValueOnce(review({ serviceStart: '2025-10-01' }))
    vi.mocked(saveClientScopeReview).mockRejectedValueOnce(new ApiError(409, 'Service start changed.'))
      .mockResolvedValueOnce(review({ serviceStart: '2024-04-14' }))
    render(<ClientReviewRecord clientId="client-1" />)
    expect(await screen.findByText('From the signed engagement.')).toBeVisible()
    const date = screen.getByLabelText('Service start date')
    fireEvent.change(date, { target: { value: '2024-04-14' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save service start' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The record has been refreshed. Your draft is still here.')
    expect(date).toHaveValue('2024-04-14')
    fireEvent.click(screen.getByRole('button', { name: 'Save service start' }))
    const actions = vi.mocked(saveClientScopeReview).mock.calls.map(([, action]) => action)
    expect(actions[0]).toMatchObject({ previousStart: '2025-08-11' })
    expect(actions[1]).toMatchObject({ previousStart: '2025-10-01' })
    expect(actions[1]?.id).not.toBe(actions[0]?.id)
    await screen.findByText('Service start saved.')
  })

  it('keeps a private note draft and reuses its id after a failed save', async () => {
    vi.mocked(saveClientScopeReview).mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce(review())
    render(<ClientReviewRecord clientId="client-1" />)
    const note = await screen.findByLabelText('Private review note')
    fireEvent.change(note, { target: { value: 'Review the proposed rate.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save private note' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your changes are still here.')
    expect(note).toHaveValue('Review the proposed rate.')
    expect(note).toHaveAttribute('maxlength', '2000')
    fireEvent.click(screen.getByRole('button', { name: 'Save private note' }))
    expect(await screen.findByText('Private review note saved.')).toBeVisible()
    const calls = vi.mocked(saveClientScopeReview).mock.calls
    expect(calls[1]).toEqual(calls[0])
    expect(note).toHaveValue('')
  })

  it('keeps a pending date based on the original start even when saving a note returns a newer date', async () => {
    const changed = review({ serviceStart: '2025-10-01' })
    vi.mocked(getClientScopeReview)
      .mockResolvedValueOnce(review({ serviceStart: null, recordedStart: null, dueYear: null }))
      .mockResolvedValueOnce(changed)
    vi.mocked(saveClientScopeReview)
      .mockResolvedValueOnce(changed)
      .mockRejectedValueOnce(new ApiError(409, 'Service start changed.'))
      .mockResolvedValueOnce(review({ serviceStart: '2024-04-14' }))
    render(<ClientReviewRecord clientId="client-1" />)
    const date = await screen.findByLabelText('Service start date')
    fireEvent.change(date, { target: { value: '2024-04-14' } })
    fireEvent.change(screen.getByLabelText('Private review note'), { target: { value: 'Check scope.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save private note' }))
    await screen.findByText('Private review note saved.')
    expect(date).toHaveValue('2024-04-14')
    fireEvent.click(screen.getByRole('button', { name: 'Save service start' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The record has been refreshed.')
    expect(saveClientScopeReview).toHaveBeenNthCalledWith(2, 'client-1', {
      id: expect.any(String), kind: 'start', serviceStart: '2024-04-14', previousStart: null,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save service start' }))
    await screen.findByText('Service start saved.')
    expect(saveClientScopeReview).toHaveBeenNthCalledWith(3, 'client-1', {
      id: expect.any(String), kind: 'start', serviceStart: '2024-04-14', previousStart: '2025-10-01',
    })
  })

  it('reports an acknowledged retry whose service start has since changed', async () => {
    vi.mocked(saveClientScopeReview)
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce(review({ serviceStart: '2025-10-01' }))
    render(<ClientReviewRecord clientId="client-1" />)
    const date = await screen.findByLabelText('Service start date')
    fireEvent.change(date, { target: { value: '2024-04-14' } })
    const submit = screen.getByRole('button', { name: 'Save service start' })
    fireEvent.click(submit)
    await screen.findByRole('alert')
    fireEvent.click(submit)
    expect(await screen.findByText('Your change was recorded. The service start has since changed.')).toBeVisible()
    expect(date).toHaveValue('2025-10-01')
    const calls = vi.mocked(saveClientScopeReview).mock.calls
    expect(calls[1]).toEqual(calls[0])
  })

  it('holds completion until the comparison, private note and start date are settled', async () => {
    const { rerender } = render(<ClientReviewRecord clientId="client-1" comparisonPending />)
    const complete = await screen.findByRole('button', { name: 'Reviewed' })
    expect(complete).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Review with a note' })).toBeDisabled()
    rerender(<ClientReviewRecord clientId="client-1" />)
    expect(complete).toBeEnabled()
    const note = screen.getByLabelText('Private review note')
    fireEvent.change(note, { target: { value: 'Check amounts' } })
    expect(complete).toBeDisabled()
    fireEvent.change(note, { target: { value: '' } })
    expect(complete).toBeEnabled()
    fireEvent.change(screen.getByLabelText('Service start date'), { target: { value: '2025-01-01' } })
    expect(complete).toBeDisabled()
    expect(saveClientScopeReview).not.toHaveBeenCalled()
  })

  it('preserves a canceled completion note and prevents accidentally bypassing it', async () => {
    render(<ClientReviewRecord clientId="client-1" />)
    const open = await screen.findByRole('button', { name: 'Review with a note' })
    fireEvent.click(open)
    fireEvent.change(screen.getByLabelText('Completion note (optional)'), { target: { value: 'Check fees.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Reviewed' })).toBeDisabled()
    fireEvent.click(open)
    expect(screen.getByLabelText('Completion note (optional)')).toHaveValue('Check fees.')
    expect(saveClientScopeReview).not.toHaveBeenCalled()
  })

  it('marks the due year Reviewed in one click and shows the dated history', async () => {
    vi.mocked(saveClientScopeReview).mockResolvedValueOnce(review({ dueYear: null, history: [{
      id: 'complete-2026', kind: 'complete', serviceStart: null, year: 2026, note: '',
      actorId: 'owner', createdAt: '2026-12-03T15:00:00Z',
    }] }))
    render(<ClientReviewRecord clientId="client-1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reviewed' }))
    expect(saveClientScopeReview).toHaveBeenCalledTimes(1)
    expect(saveClientScopeReview).toHaveBeenCalledWith('client-1', {
      id: expect.any(String), kind: 'complete', year: 2026,
    })
    expect(await screen.findByText('Annual review for 2026 completed')).toBeVisible()
    expect(screen.getByText('Dec 3, 2026')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reviewed' })).not.toBeInTheDocument()
  })

  it('records a dated annual completion after confirmation', async () => {
    vi.mocked(saveClientScopeReview).mockResolvedValueOnce(review({ dueYear: null, history: [{
      id: 'complete-2026', kind: 'complete', serviceStart: null, year: 2026, note: 'Reviewed terms.',
      actorId: 'owner', createdAt: '2026-10-01T15:00:00Z',
    }] }))
    render(<ClientReviewRecord clientId="client-1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Review with a note' }))
    const dialog = screen.getByRole('dialog', { name: 'Complete annual review for 2026?' })
    expect(saveClientScopeReview).not.toHaveBeenCalled()
    fireEvent.change(within(dialog).getByLabelText('Completion note (optional)'), { target: { value: 'Reviewed terms.' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark review complete' }))
    expect(saveClientScopeReview).toHaveBeenCalledWith('client-1', {
      id: expect.any(String), kind: 'complete', year: 2026, note: 'Reviewed terms.',
    })
    expect(await screen.findByText('Annual review for 2026 completed')).toBeVisible()
    expect(screen.getByText('Oct 1, 2026')).toBeVisible()
    expect(screen.getByText('Reviewed terms.')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the completion draft after a refusal and prevents a different year from being marked by that dialog', async () => {
    vi.mocked(getClientScopeReview).mockResolvedValueOnce(review()).mockResolvedValueOnce(review({ dueYear: 2027 }))
    vi.mocked(saveClientScopeReview).mockRejectedValueOnce(new ApiError(409, 'This review has changed.'))
    render(<ClientReviewRecord clientId="client-1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Review with a note' }))
    const dialog = screen.getByRole('dialog')
    const note = within(dialog).getByLabelText('Completion note (optional)')
    fireEvent.change(note, { target: { value: 'Keep these notes' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark review complete' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This review has changed.')
    expect(note).toHaveValue('Keep these notes')
    expect(within(dialog).getByRole('button', { name: 'Mark review complete' })).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Review with a note' }))
    const newDialog = screen.getByRole('dialog', { name: 'Complete annual review for 2027?' })
    const newNote = within(newDialog).getByLabelText('Completion note (optional)')
    expect(newNote).toHaveValue('')
    fireEvent.change(newNote, { target: { value: 'Notes for 2027 only' } })
    fireEvent.click(within(newDialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Review with a note' }))
    expect(newNote).toHaveValue('Notes for 2027 only')
  })
})
