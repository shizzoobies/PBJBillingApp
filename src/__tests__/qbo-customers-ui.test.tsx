import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QboCustomerMappings } from '../components/QboCustomerMappings'
import { fetchQboCustomers, saveQboCustomerMappings } from '../lib/api'
import { ApiError, type QboCustomers } from '../lib/types'

vi.mock('../lib/api', () => ({ fetchQboCustomers: vi.fn(), saveQboCustomerMappings: vi.fn() }))
const data: QboCustomers = { realmId: 'demo',
  clients: [{ clientId: 'one', name: 'Client One', active: true }, { clientId: 'two', name: 'Client Two', active: true }],
  customers: [{ id: 'q1', name: 'Customer One: Subcustomer', active: true }, { id: 'q2', name: 'Customer Two', active: true }], mappings: [],
}
const busy = vi.fn(), dirty = vi.fn()
function mount() { return render(<QboCustomerMappings disabled={false} realmId='demo' onReloadConnection={vi.fn()} onBusyChange={busy} onDirtyChange={dirty} />) }
async function load() { fireEvent.click(screen.getByRole('button', { name: 'Load customer links' })); await screen.findByLabelText('PBJ client') }
function choose(client = 'one', customer = 'q1') {
  fireEvent.change(screen.getByLabelText('PBJ client'), { target: { value: client } })
  fireEvent.change(screen.getByLabelText('QuickBooks customer for Client ' + (client === 'one' ? 'One' : 'Two')), { target: { value: customer } })
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(fetchQboCustomers).mockResolvedValue(data)
  vi.mocked(saveQboCustomerMappings).mockImplementation(async mappings => ({ mappings }))
})
describe('QuickBooks customer mapping', () => {
  it('refuses edits when the directory belongs to another company', async () => {
    vi.mocked(fetchQboCustomers).mockResolvedValue({ ...data, realmId: 'another-company', mappings: [{ clientId: 'one', qboCustomerId: 'q1' }] })
    mount(); await load()
    expect(screen.getByLabelText('PBJ client')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save customer links' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reload QuickBooks connection' })).toBeEnabled()
    expect(saveQboCustomerMappings).not.toHaveBeenCalled()
  })
  it('requires an explicit reload after a stale save and keeps draft choices as a reference', async () => {
    mount(); await load(); choose()
    vi.mocked(saveQboCustomerMappings).mockRejectedValueOnce(new ApiError(409, 'Customer links changed.', 'qbo_customer_mappings_changed'))
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await screen.findByText('Customer links changed.')
    expect(screen.getByRole('button', { name: 'Save customer links' })).toBeDisabled()
    expect(screen.getByLabelText('QuickBooks customer for Client One')).toHaveValue('q1')
    const latest = [{ clientId: 'two', qboCustomerId: 'q2' }]
    vi.mocked(fetchQboCustomers).mockResolvedValueOnce({ ...data, mappings: latest })
    fireEvent.click(screen.getByRole('button', { name: 'Reload latest customer links' }))
    await screen.findByText('Your choices before reloading')
    expect(screen.getByText('Client One: Customer One: Subcustomer')).toBeVisible()
    expect(screen.getByLabelText('QuickBooks customer for Client One')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Save customer links' })).toBeDisabled()
    choose()
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await screen.findByText(/Customer links saved. Preview payroll/)
    expect(saveQboCustomerMappings).toHaveBeenLastCalledWith([...latest, { clientId: 'one', qboCustomerId: 'q1' }], latest, 'demo', expect.any(AbortSignal))
    expect(screen.queryByText('Your choices before reloading')).not.toBeInTheDocument()
  })
  it('loads on request, saves explicit links and preserves drafts on failure', async () => {
    mount()
    expect(fetchQboCustomers).not.toHaveBeenCalled()
    await load()
    choose()
    expect(saveQboCustomerMappings).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Refresh customer links' })).toBeDisabled()
    expect(dirty).toHaveBeenLastCalledWith(true)
    vi.mocked(saveQboCustomerMappings).mockRejectedValueOnce(new ApiError(503, 'Try saving again.'))
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await screen.findByText('Try saving again.')
    expect(screen.getByLabelText('QuickBooks customer for Client One')).toHaveValue('q1')
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await screen.findByText(/Customer links saved. Preview payroll/)
    expect(saveQboCustomerMappings).toHaveBeenLastCalledWith([{ clientId: 'one', qboCustomerId: 'q1' }], [], 'demo', expect.any(AbortSignal))
    expect(dirty).toHaveBeenLastCalledWith(false)
  })
  it('keeps choices across client navigation and prevents shared customer targets', async () => {
    mount(); await load(); choose()
    fireEvent.change(screen.getByLabelText('PBJ client'), { target: { value: 'two' } })
    expect(screen.getByRole('option', { name: /Customer One.*linked to another/ })).toBeDisabled()
    choose('two', 'q2')
    fireEvent.change(screen.getByLabelText('PBJ client'), { target: { value: 'one' } })
    expect(screen.getByLabelText('QuickBooks customer for Client One')).toHaveValue('q1')
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await waitFor(() => expect(saveQboCustomerMappings).toHaveBeenCalledWith([{ clientId: 'one', qboCustomerId: 'q1' }, { clientId: 'two', qboCustomerId: 'q2' }], [], 'demo', expect.any(AbortSignal)))
  })
  it('finds clients and subcustomers beyond the first hundred without losing a selection', async () => {
    vi.mocked(fetchQboCustomers).mockResolvedValue({ ...data,
      clients: Array.from({ length: 150 }, (_, i) => ({ clientId: String(i), name: 'Client ' + i, active: true })),
      customers: Array.from({ length: 150 }, (_, i) => ({ id: String(i), name: 'Parent: Customer ' + i, active: true })),
    })
    mount(); await load()
    expect(screen.queryByRole('option', { name: 'Client 149' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Find a PBJ client'), { target: { value: '149' } })
    fireEvent.change(screen.getByLabelText('PBJ client'), { target: { value: '149' } })
    fireEvent.change(screen.getByLabelText('Find a QuickBooks customer or subcustomer'), { target: { value: '149' } })
    fireEvent.change(screen.getByLabelText('QuickBooks customer for Client 149'), { target: { value: '149' } })
    fireEvent.change(screen.getByLabelText('Find a QuickBooks customer or subcustomer'), { target: { value: 'nothing matches' } })
    expect(screen.getByLabelText('QuickBooks customer for Client 149')).toHaveValue('149')
    fireEvent.change(screen.getByLabelText('Find a PBJ client'), { target: { value: 'nothing matches' } })
    expect(screen.getByLabelText('PBJ client')).toHaveValue('149')
  })
  it('allows removing stale links but does not allow new inactive targets', async () => {
    vi.mocked(fetchQboCustomers).mockResolvedValue({ ...data, clients: [{ ...data.clients[0], active: false }], mappings: [{ clientId: 'one', qboCustomerId: 'gone' }] })
    mount(); await load()
    fireEvent.change(screen.getByLabelText('PBJ client'), { target: { value: 'one' } })
    expect(screen.getByLabelText('QuickBooks customer for Client One')).toHaveValue('gone')
    expect(screen.getByRole('option', { name: 'Customer Two' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('QuickBooks customer for Client One'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await waitFor(() => expect(saveQboCustomerMappings).toHaveBeenCalledWith([], [{ clientId: 'one', qboCustomerId: 'gone' }], 'demo', expect.any(AbortSignal)))
  })
  it('preserves loaded data on failed refresh and cancels delayed requests on unmount', async () => {
    const view = mount(); await load()
    vi.mocked(fetchQboCustomers).mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh customer links' }))
    await screen.findByRole('alert')
    expect(screen.getByLabelText('PBJ client')).toBeVisible()
    let resolve!: (value: QboCustomers) => void
    vi.mocked(fetchQboCustomers).mockReturnValueOnce(new Promise(done => { resolve = done }))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh customer links' }))
    const signal = vi.mocked(fetchQboCustomers).mock.calls.at(-1)![0]!
    view.unmount()
    expect(signal.aborted).toBe(true)
    resolve(data)
    expect(busy).toHaveBeenLastCalledWith(false)
  })
})
