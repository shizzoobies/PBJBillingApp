import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QboSettings } from '../components/QboSettings'
import { QboPayroll } from '../components/QboPayroll'
import * as api from '../lib/api'
import { ApiError, type QboEmployees, type QboPreview, type QboStatus } from '../lib/types'

vi.mock('../lib/api', () => ({
  fetchQboCustomers: vi.fn(), fetchQboStatus: vi.fn(), fetchQboEmployees: vi.fn(), saveQboMappings: vi.fn(),
  connectQbo: vi.fn(), disconnectQbo: vi.fn(), previewQboHours: vi.fn(), sendQboHours: vi.fn(),
}))
const connected: QboStatus = { configured: true, connected: true, environment: 'sandbox', realmId: 'demo', companyName: 'Demo company', reconnectRequired: false }
const employees: QboEmployees = { realmId: 'demo',
  people: [{ userId: 'one', name: 'Sample One', active: true }, { userId: 'two', name: 'Sample Two', active: true }],
  employees: [{ id: 'q1', name: 'QBO One', active: true }, { id: 'q2', name: 'QBO Two', active: true }], mappings: [],
}
const preview: QboPreview = {
  periodStart: '2026-11-15', periodEnd: '2026-11-28', ready: true, previewToken: 'opaque-token', issues: [], skipped: [],
  rows: [{ employeeId: 'one', name: 'Sample One', qboEmployeeId: 'q1', clientId: 'client-one', clientName: 'Sample Client', qboCustomerId: 'customer-one', date: '2026-11-16', appHours: 1.2345, minutes: 74, action: 'create' }],
}
function settings(url = '/settings') { return render(<MemoryRouter initialEntries={[url]}><QboSettings /></MemoryRouter>) }
function payroll(period = preview.periodStart) { return render(<MemoryRouter><QboPayroll periodStart={period} /></MemoryRouter>) }
async function openPreview() {
  fireEvent.click(await screen.findByRole('button', { name: 'Preview QuickBooks hours' }))
  await screen.findByRole('table', { name: 'Daily time records and proposed changes' })
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.fetchQboCustomers).mockResolvedValue({ realmId: 'demo', clients: [], customers: [], mappings: [] })
  vi.mocked(api.fetchQboStatus).mockResolvedValue(connected)
  vi.mocked(api.fetchQboEmployees).mockResolvedValue(employees)
  vi.mocked(api.previewQboHours).mockResolvedValue(preview)
  vi.mocked(api.sendQboHours).mockResolvedValue({ created: 1, updated: 0, deleted: 0, unchanged: 0 })
})

describe('QuickBooks owner settings', () => {
  it('requires fresh employee links after a stale save and sends the loaded company', async () => {
    settings()
    fireEvent.change(await screen.findByLabelText('Sample One'), { target: { value: 'q1' } })
    vi.mocked(api.saveQboMappings).mockRejectedValueOnce(new ApiError(409, 'Employee links changed.', 'qbo_employee_mappings_changed'))
    fireEvent.click(screen.getByRole('button', { name: 'Save employee links' }))
    await screen.findByText('Employee links changed.')
    expect(screen.getByRole('button', { name: 'Save employee links' })).toBeDisabled()
    const latest = [{ employeeId: 'two', qboEmployeeId: 'q2' }]
    vi.mocked(api.fetchQboEmployees).mockResolvedValueOnce({ ...employees, mappings: latest })
    fireEvent.click(screen.getByRole('button', { name: 'Reload latest employee links' }))
    await waitFor(() => expect(screen.getByLabelText('Sample Two')).toHaveValue('q2'))
    expect(screen.getByText('Sample One: QBO One')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Sample One'), { target: { value: 'q1' } })
    vi.mocked(api.saveQboMappings).mockResolvedValueOnce({ mappings: [...latest, { employeeId: 'one', qboEmployeeId: 'q1' }] })
    fireEvent.click(screen.getByRole('button', { name: 'Save employee links' }))
    await screen.findByText(/Employee links saved/)
    expect(api.saveQboMappings).toHaveBeenLastCalledWith([...latest, { employeeId: 'one', qboEmployeeId: 'q1' }], latest, 'demo', expect.any(AbortSignal))
  })

  it('holds employee edits when the directory and displayed company differ', async () => {
    vi.mocked(api.fetchQboEmployees).mockResolvedValue({ ...employees, realmId: 'another-company' })
    settings()
    expect(await screen.findByLabelText('Sample One')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save employee links' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reload latest employee links' })).toBeEnabled()
  })
  it('keeps the saved company visible when reconnection is required', async () => {
    vi.mocked(api.fetchQboStatus).mockResolvedValue({ ...connected, connected: false, reconnectRequired: true })
    settings()
    await screen.findByRole('button', { name: 'Reconnect QuickBooks' })
    expect(screen.getByRole('alert')).toHaveTextContent('Reconnect Demo company in QuickBooks')
    expect(screen.getByRole('alert')).toHaveTextContent('Authorize that same company')
    expect(api.fetchQboEmployees).not.toHaveBeenCalled()
  })

  it('refreshes status once when employee lookup discovers a revoked token', async () => {
    vi.mocked(api.fetchQboStatus).mockResolvedValueOnce(connected)
      .mockResolvedValue({ ...connected, connected: false, reconnectRequired: true })
    vi.mocked(api.fetchQboEmployees).mockRejectedValue(new ApiError(409, 'Reconnect QuickBooks.'))
    settings()
    await screen.findByRole('button', { name: 'Reconnect QuickBooks' })
    expect(api.fetchQboStatus).toHaveBeenCalledTimes(2)
    expect(api.fetchQboEmployees).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Save employee links' })).not.toBeInTheDocument()
  })

  it('retains existing links when refreshing employees fails normally', async () => {
    vi.mocked(api.fetchQboEmployees).mockResolvedValueOnce({ ...employees, mappings: [{ employeeId: 'one', qboEmployeeId: 'q1' }] })
      .mockRejectedValue(new Error('offline'))
    settings()
    expect(await screen.findByLabelText('Sample One')).toHaveValue('q1')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh QuickBooks status' }))
    await screen.findByRole('alert')
    expect(screen.getByLabelText('Sample One')).toHaveValue('q1')
    expect(api.fetchQboStatus).toHaveBeenCalledTimes(3)
    expect(api.fetchQboEmployees).toHaveBeenCalledTimes(2)
  })

  it('shows declined consent as a neutral status', async () => {
    settings('/settings?qbo=cancelled')
    expect(await screen.findByText('QuickBooks was not connected.')).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
  it('explains missing configuration and offers no connection action', async () => {
    vi.mocked(api.fetchQboStatus).mockResolvedValue({ ...connected, configured: false, connected: false })
    settings()
    await screen.findByText(/QuickBooks is not configured/)
    expect(screen.queryByRole('button', { name: 'Connect QuickBooks' })).not.toBeInTheDocument()
    expect(api.fetchQboEmployees).not.toHaveBeenCalled()
  })

  it('shows successful callback only after confirmed connection and requires explicit mapping', async () => {
    settings('/settings?qbo=connected')
    await screen.findByText('QuickBooks connection completed.')
    const field = await screen.findByLabelText('Sample One')
    expect(field).toHaveValue('')
    expect(api.saveQboMappings).not.toHaveBeenCalled()
    fireEvent.change(field, { target: { value: 'q1' } })
    vi.mocked(api.saveQboMappings).mockRejectedValueOnce(new ApiError(503, 'Connection unavailable.'))
      .mockResolvedValueOnce({ mappings: [{ employeeId: 'one', qboEmployeeId: 'q1' }] })
    fireEvent.click(screen.getByRole('button', { name: 'Save employee links' }))
    await screen.findByText('Connection unavailable.')
    expect(field).toHaveValue('q1')
    fireEvent.click(screen.getByRole('button', { name: 'Save employee links' }))
    await screen.findByText(/Employee links saved/)
    expect(api.saveQboMappings).toHaveBeenLastCalledWith([{ employeeId: 'one', qboEmployeeId: 'q1' }], [], 'demo', expect.any(AbortSignal))
  })

  it('prevents duplicate links and disables refresh while selections are unsaved', async () => {
    settings()
    fireEvent.change(await screen.findByLabelText('Sample One'), { target: { value: 'q1' } })
    fireEvent.change(screen.getByLabelText('Sample Two'), { target: { value: 'q1' } })
    expect(screen.getByRole('button', { name: 'Save employee links' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Refresh QuickBooks status' })).toBeDisabled()
    expect(api.saveQboMappings).not.toHaveBeenCalled()
  })

  it('requires a separate disconnect confirmation', async () => {
    settings()
    await screen.findByLabelText('Sample One')
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect QuickBooks' }))
    expect(api.disconnectQbo).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel disconnect' }))
    expect(screen.queryByRole('button', { name: 'Confirm disconnect' })).not.toBeInTheDocument()
  })

  it('lets an owner remove an inactive link without assigning a new target', async () => {
    vi.mocked(api.fetchQboEmployees).mockResolvedValue({ ...employees, people: [{ ...employees.people[0], active: false }], mappings: [{ employeeId: 'one', qboEmployeeId: 'q1' }] })
    settings()
    const field = await screen.findByLabelText('Sample One (inactive)')
    expect(field).not.toBeDisabled()
    expect(screen.getByRole('option', { name: 'QBO Two' })).toBeDisabled()
    fireEvent.change(field, { target: { value: '' } })
    expect(screen.getByRole('button', { name: 'Save employee links' })).toBeEnabled()
  })

  it('can retry an employee-list failure without losing saved mappings', async () => {
    vi.mocked(api.fetchQboEmployees).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(employees)
    settings()
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh QuickBooks status' }))
    await screen.findByLabelText('Sample One')
  })
})

describe('QuickBooks payroll preview', () => {
  it('shows client allocations and employee totals while explaining held hours', async () => {
    vi.mocked(api.previewQboHours).mockResolvedValue({ ...preview, ready: false, previewToken: null,
      issues: [{ code: 'unassigned', message: 'Assign the legacy or manual hours to a client before sending.' }],
      rows: [preview.rows[0], { ...preview.rows[0], clientId: 'two', clientName: 'Second Client', qboCustomerId: null, appHours: 0.5, minutes: 30, action: 'held' }, { ...preview.rows[0], clientId: null, clientName: 'Unassigned hours', qboCustomerId: null, appHours: 0.25, minutes: 15, action: 'held' }],
    })
    payroll()
    await openPreview()
    expect(screen.getByRole('columnheader', { name: 'Client' })).toBeVisible()
    expect(screen.getByText('Second Client')).toBeVisible()
    expect(screen.getByText('Customer not linked')).toBeVisible()
    expect(screen.getByText('Unassigned hours')).toBeVisible()
    expect(screen.getByLabelText('Employee totals')).toHaveTextContent('1.9845 app hours; 119 QuickBooks minutes')
    expect(screen.getByText('Assign the legacy or manual hours to a client before sending.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Send hours to QuickBooks' })).toBeDisabled()
  })
  it('keeps full-mode shared and unassigned holds distinct on the same day', async () => {
    vi.mocked(api.previewQboHours).mockResolvedValue({ ...preview, ready: false, previewToken: null,
      issues: [{ code: 'qbo_full_multi_client', message: 'Full-mode shared time has no payroll allocation by client.' }, { code: 'qbo_client_unassigned', message: 'Manual or legacy time needs a client.' }],
      rows: [{ ...preview.rows[0], clientId: null, qboCustomerId: null, clientName: 'Shared time', reason: 'full_multi_client', action: 'held' }, { ...preview.rows[0], clientId: null, qboCustomerId: null, clientName: 'Unassigned time', reason: 'unassigned', action: 'held' }],
    })
    payroll(); await openPreview()
    expect(screen.getByText('Full-mode shared time needs a payroll allocation by client.')).toBeVisible()
    expect(screen.getByText('Assign these hours to a client before sending.')).toBeVisible()
    expect(screen.getByText('Manual or legacy time needs a client.')).toBeVisible()
    expect(screen.getAllByRole('row')).toHaveLength(3)
  })
  it('hides payroll actions when unconfigured and never previews automatically', async () => {
    vi.mocked(api.fetchQboStatus).mockResolvedValue({ ...connected, configured: false })
    const { container } = payroll()
    await waitFor(() => expect(api.fetchQboStatus).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
    expect(api.previewQboHours).not.toHaveBeenCalled()
  })

  it('links to Settings when reconnection is required', async () => {
    vi.mocked(api.fetchQboStatus).mockResolvedValue({ ...connected, reconnectRequired: true })
    payroll()
    expect(await screen.findByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings#quickbooks')
    expect(screen.queryByRole('button', { name: 'Preview QuickBooks hours' })).not.toBeInTheDocument()
  })

  it('shows daily minutes and rounding, then sends only the server token on explicit action', async () => {
    payroll()
    await openPreview()
    expect(screen.getByText(/Rounding difference: -0.07 minutes/)).toBeVisible()
    expect(api.sendQboHours).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Send hours to QuickBooks' }))
    fireEvent.click(screen.getByRole('button', { name: /Sending hours to QuickBooks/ }))
    await screen.findByText(/QuickBooks send completed: 1 created/)
    expect(api.sendQboHours).toHaveBeenCalledTimes(1)
    expect(api.sendQboHours).toHaveBeenCalledWith('2026-11-15', 'opaque-token', expect.any(AbortSignal))
    expect(screen.getByRole('button', { name: 'Send hours to QuickBooks' })).toBeDisabled()
  })

  it('shows blocked and unmapped issues and refuses send', async () => {
    vi.mocked(api.previewQboHours).mockResolvedValue({ ...preview, ready: false, previewToken: null, issues: [{ code: 'unmapped', message: 'Sample One needs an employee link.' }], rows: [{ ...preview.rows[0], action: 'held', qboEmployeeId: null }] })
    payroll()
    await openPreview()
    expect(screen.getByText('Sample One needs an employee link.')).toBeVisible()
    expect(screen.getByText('Blocked (employee not linked)')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Send hours to QuickBooks' })).toBeDisabled()
  })

  it('explains skipped people without turning a nonblocking omission into a send refusal', async () => {
    vi.mocked(api.previewQboHours).mockResolvedValue({ ...preview, skipped: [{ employeeId: 'two', name: 'Sample Two', appHours: 2, reason: 'No confirmed hourly mapping.' }] })
    payroll()
    await openPreview()
    expect(screen.getByRole('heading', { name: 'Not included' })).toBeVisible()
    expect(screen.getByText(/No confirmed hourly mapping/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Send hours to QuickBooks' })).toBeEnabled()
  })

  it('reports an unchanged preview without suggesting an issue must be fixed', async () => {
    vi.mocked(api.previewQboHours).mockResolvedValue({ ...preview, ready: false, previewToken: null, rows: [{ ...preview.rows[0], action: 'unchanged' }] })
    payroll()
    await openPreview()
    expect(screen.getByText('No changes to send. QuickBooks already matches this preview.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Send hours to QuickBooks' })).toBeDisabled()
  })

  it('invalidates a preview after an uncertain send and requires a fresh preview', async () => {
    vi.mocked(api.sendQboHours).mockRejectedValue(new ApiError(502, 'Some time could not be confirmed.'))
    payroll()
    await openPreview()
    fireEvent.click(screen.getByRole('button', { name: 'Send hours to QuickBooks' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Preview again to check what reached QuickBooks')
    expect(screen.getByRole('button', { name: 'Send hours to QuickBooks' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Preview QuickBooks hours' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send hours to QuickBooks' })).toBeEnabled())
    expect(api.sendQboHours).toHaveBeenCalledTimes(1)
  })

  it('discards an old period preview even when the response arrives after navigation', async () => {
    let resolvePreview!: (value: QboPreview) => void
    vi.mocked(api.previewQboHours).mockReturnValueOnce(new Promise(resolve => { resolvePreview = resolve }))
    const view = payroll()
    fireEvent.click(await screen.findByRole('button', { name: 'Preview QuickBooks hours' }))
    const oldSignal = vi.mocked(api.previewQboHours).mock.calls[0][1]
    view.rerender(<MemoryRouter><QboPayroll periodStart="2026-11-29" /></MemoryRouter>)
    resolvePreview(preview)
    await screen.findByRole('button', { name: 'Preview QuickBooks hours' })
    expect(oldSignal?.aborted).toBe(true)
    expect(screen.queryByRole('button', { name: 'Send hours to QuickBooks' })).not.toBeInTheDocument()
  })

  it('aborts pending reads on unmount', async () => {
    const view = payroll()
    await screen.findByRole('button', { name: 'Preview QuickBooks hours' })
    const signal = vi.mocked(api.fetchQboStatus).mock.calls[0][0]
    view.unmount()
    expect(signal?.aborted).toBe(true)
  })
})

it('allows reviewing a production period without offering a send even if a preview has a token', async () => {
  vi.mocked(api.fetchQboStatus).mockResolvedValue({ ...connected, environment: 'production' })
  payroll()
  await openPreview()
  expect(screen.getByText('Preview only.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Send hours to QuickBooks' })).toBeNull()
  expect(api.sendQboHours).not.toHaveBeenCalled()
})
