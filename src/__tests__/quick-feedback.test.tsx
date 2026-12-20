import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QuickFeedback } from '../components/QuickFeedback'
import { captureWorkspace, flattenScreenshot, maskPrivateFields, paintScreenshot } from '../lib/feedbackScreenshot'
import { fetchFeatureRequests, uploadFeedbackAttachment } from '../lib/api'

const addFeatureRequest = vi.fn()
vi.mock('../AppContext', () => ({ useAppContext: () => ({
  addFeatureRequest, sessionUser: { id: 'emp-patrice', name: 'Brittany' },
}) }))
vi.mock('../lib/api', () => ({
  createFeedbackAbortController: () => new AbortController(),
  fetchFeatureRequests: vi.fn(), uploadFeedbackAttachment: vi.fn(),
}))
vi.mock('../lib/feedbackScreenshot', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/feedbackScreenshot')>(),
  captureWorkspace: vi.fn(), flattenScreenshot: vi.fn(),
}))

const png = new File(['flattened'], 'quick-feedback.png', { type: 'image/png' })
beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(), fillRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D)
  vi.mocked(captureWorkspace).mockResolvedValue(document.createElement('canvas'))
  vi.mocked(flattenScreenshot).mockResolvedValue(png)
  addFeatureRequest.mockResolvedValue({ id: 'ticket-a' })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

async function open() {
  render(<MemoryRouter initialEntries={['/clients/private-id?access=secret#billing']}><QuickFeedback /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Quick Feedback' }))
  await waitFor(() => expect(screen.queryByText(/Preparing screenshot/)).toBeNull())
  const submit = screen.getByRole('button', { name: 'Submit update' })
  expect(submit).toBeDisabled()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Show a subtotal' } })
  return submit
}

describe('Quick Feedback', () => {
  it('uses the phone tools row and follows an open timer without duplicating the camera', async () => {
    const tools = document.createElement('div')
    const timer = document.createElement('dialog')
    timer.className = 'start-timer-modal'
    const slot = document.createElement('span')
    slot.className = 'timer-feedback-slot'
    timer.append(slot)
    document.body.append(tools, timer)
    try {
      render(<MemoryRouter><QuickFeedback tools={tools} /></MemoryRouter>)
      const camera = () => screen.getByRole('button', { name: 'Quick Feedback' })
      expect(tools).toContainElement(camera())
      timer.showModal()
      await waitFor(() => expect(slot).toContainElement(camera()))
      timer.close()
      await waitFor(() => expect(tools).toContainElement(camera()))
    } finally {
      tools.remove()
      timer.remove()
    }
  })

  it('masks credential panels and payment URLs in the cloned document', () => {
    const copy = document.implementation.createHTMLDocument()
    copy.body.innerHTML = '<section data-feedback-private><code>backup</code></section><input type="password"><input readonly value="https://example.invalid/pay">'
    maskPrivateFields(copy)
    expect(copy.querySelector('section')?.style.visibility).toBe('hidden')
    expect(copy.querySelector('input')?.style.visibility).toBe('hidden')
    expect(copy.querySelector<HTMLInputElement>('input[readonly]')?.value).toBe('')
  })

  it('paints an opaque blackout outwards on whole pixels even for a reverse drag', () => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    paintScreenshot(canvas, document.createElement('canvas'), [
      { tool: 'blackout', start: { x: 18.2, y: 37.1 }, end: { x: 1.7, y: 22.5 } },
    ])
    expect(ctx.fillStyle).toBe('#000')
    expect(ctx.fillRect).toHaveBeenCalledWith(1, 22, 18, 16)
  })

  it('discards a captured draft with no ticket or upload', async () => {
    const submit = await open()
    expect(submit).toBeEnabled()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(addFeatureRequest).not.toHaveBeenCalled()
    expect(uploadFeedbackAttachment).not.toHaveBeenCalled()
  })

  it('retries the same file and ticket and thanks Brittany only after success', async () => {
    vi.mocked(uploadFeedbackAttachment).mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(await open())
    const retry = await screen.findByRole('button', { name: 'Retry screenshot' })
    expect(screen.queryByText('Thanks, Brittany!')).toBeNull()
    fireEvent.click(retry)
    await screen.findByText('Thanks, Brittany!')
    expect(addFeatureRequest).toHaveBeenCalledTimes(1)
    const ticket = addFeatureRequest.mock.calls[0][0]
    expect(ticket.title).toBe('Clients: Show a subtotal')
    expect(ticket.description).not.toMatch(/private-id|secret/)
    expect(flattenScreenshot).toHaveBeenCalledOnce()
    const calls = vi.mocked(uploadFeedbackAttachment).mock.calls
    expect(calls[0].slice(0, 2)).toEqual(['ticket-a', png])
    expect(calls[0]).toEqual(calls[1])
  })

  it('reconciles a lost create response before retrying', async () => {
    addFeatureRequest.mockRejectedValueOnce(new Error('connection lost'))
    const submit = await open()
    fireEvent.click(submit)
    await screen.findByText('connection lost')
    vi.mocked(fetchFeatureRequests).mockResolvedValue([{ ...addFeatureRequest.mock.calls[0][0], userId: 'emp-patrice', id: 'existing' }])
    fireEvent.click(submit)
    await screen.findByText('Thanks, Brittany!')
    expect(addFeatureRequest).toHaveBeenCalledOnce()
    expect(vi.mocked(uploadFeedbackAttachment).mock.calls[0][0]).toBe('existing')
  })

  it('allows notes alone when rendering fails', async () => {
    vi.mocked(captureWorkspace).mockRejectedValueOnce(new Error('unavailable'))
    const submit = await open()
    expect(screen.getByRole('alert')).toHaveTextContent(/Capture failed/)
    fireEvent.click(submit)
    await screen.findByText('Thanks, Brittany!')
    expect(uploadFeedbackAttachment).not.toHaveBeenCalled()
  })
})
