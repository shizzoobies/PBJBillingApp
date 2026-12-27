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
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const findClient = () => screen.getByLabelText('Find a PBJ client')
const search = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } })
async function load() { await screen.findByLabelText('Find a PBJ client') }
function choose(client = 'one', customer = 'q1') {
  fireEvent.click(button(new RegExp('customer for Client ' + (client === 'one' ? 'One' : 'Two'))))
  fireEvent.click(button(customer === 'q1' ? 'Customer One: Subcustomer' : 'Customer Two'))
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
    expect(findClient()).toBeDisabled()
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
    expect(screen.getByText(/QuickBooks: Customer One: Subcustomer/)).toBeVisible()
    const latest = [{ clientId: 'two', qboCustomerId: 'q2' }]
    vi.mocked(fetchQboCustomers).mockResolvedValueOnce({ ...data, mappings: latest })
    fireEvent.click(screen.getByRole('button', { name: 'Reload latest customer links' }))
    await screen.findByText('Your choices before reloading')
    expect(screen.getByText('Client One: Customer One: Subcustomer')).toBeVisible()
    expect(button('Choose customer for Client One')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Save customer links' })).toBeDisabled()
    choose()
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await screen.findByText(/Customer links saved. Preview payroll/)
    expect(saveQboCustomerMappings).toHaveBeenLastCalledWith([...latest, { clientId: 'one', qboCustomerId: 'q1' }], latest, 'demo', expect.any(AbortSignal))
    expect(screen.queryByText('Your choices before reloading')).not.toBeInTheDocument()
  })
  it('loads automatically, saves explicit links and preserves drafts on failure', async () => {
    mount()
    await load()
    expect(fetchQboCustomers).toHaveBeenCalledTimes(1)
    choose()
    expect(saveQboCustomerMappings).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Refresh customer links' })).toBeDisabled()
    expect(dirty).toHaveBeenLastCalledWith(true)
    vi.mocked(saveQboCustomerMappings).mockRejectedValueOnce(new ApiError(503, 'Try saving again.'))
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await screen.findByText('Try saving again.')
    expect(screen.getByText(/QuickBooks: Customer One: Subcustomer/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await screen.findByText(/Customer links saved. Preview payroll/)
    expect(saveQboCustomerMappings).toHaveBeenLastCalledWith([{ clientId: 'one', qboCustomerId: 'q1' }], [], 'demo', expect.any(AbortSignal))
    expect(dirty).toHaveBeenLastCalledWith(false)
  })
  it('keeps choices across client navigation and prevents shared customer targets', async () => {
    mount(); await load(); choose()
    fireEvent.click(button('Choose customer for Client Two'))
    expect(button(/Customer One.*linked to another/)).toBeDisabled()
    fireEvent.click(button('Customer Two'))
    expect(screen.getByText(/QuickBooks: Customer One: Subcustomer/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await waitFor(() => expect(saveQboCustomerMappings).toHaveBeenCalledWith([{ clientId: 'one', qboCustomerId: 'q1' }, { clientId: 'two', qboCustomerId: 'q2' }], [], 'demo', expect.any(AbortSignal)))
  })
  it('finds clients and subcustomers beyond the first hundred without losing a selection', async () => {
    vi.mocked(fetchQboCustomers).mockResolvedValue({ ...data,
      clients: Array.from({ length: 150 }, (_, i) => ({ clientId: String(i), name: 'Client ' + i, active: true })),
      customers: Array.from({ length: 150 }, (_, i) => ({ id: String(i), name: 'Parent: Customer ' + i, active: true })),
    })
    mount(); await load()
    expect(screen.getByText('Client 149')).toBeVisible()
    search(findClient(), '149')
    expect(screen.queryByText('Client 14')).not.toBeInTheDocument()
    fireEvent.click(button('Choose customer for Client 149'))
    expect(button('Parent: Customer 149')).toBeEnabled()
    const filter = screen.getByLabelText('Find a QuickBooks customer or subcustomer')
    search(filter, 'nothing matches')
    expect(screen.getByText(/No QuickBooks customers match/)).toBeVisible()
    search(filter, '149')
    fireEvent.click(button('Parent: Customer 149'))
    search(findClient(), 'nothing matches')
    expect(screen.getByText(/No PBJ clients match/)).toBeVisible()
    fireEvent.click(button('Clear search'))
    expect(screen.getByText(/QuickBooks: Parent: Customer 149/)).toBeVisible()
    expect(saveQboCustomerMappings).not.toHaveBeenCalled()
  })
  it('retries a failed initial lookup without confusing it with an empty directory', async () => {
    vi.mocked(fetchQboCustomers).mockRejectedValueOnce(new Error('offline'))
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Try loading again' }))
    await load()
    expect(screen.getByText('Client One')).toBeVisible()
    expect(screen.getByText('Client Two')).toBeVisible()
  })
  it('waits for employee loading and preserves matching drafts across employee saves', async () => {
    const renderMapping = (disabled: boolean) => <QboCustomerMappings disabled={disabled} realmId="demo" onReloadConnection={vi.fn()} onBusyChange={busy} onDirtyChange={dirty} />
    const view = render(renderMapping(true))
    expect(fetchQboCustomers).not.toHaveBeenCalled()
    view.rerender(renderMapping(false))
    await load()
    choose()
    view.rerender(renderMapping(true))
    view.rerender(renderMapping(false))
    expect(fetchQboCustomers).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/QuickBooks: Customer One: Subcustomer/)).toBeVisible()
  })
  it('explains empty directories and preserves the refresh action', async () => {
    vi.mocked(fetchQboCustomers).mockResolvedValue({ ...data, clients: [], customers: [] })
    mount(); await load()
    expect(screen.getByText(/No PBJ clients were returned/)).toBeVisible()
    expect(screen.getByText(/No customers were returned/)).toBeVisible()
    expect(button('Refresh customer links')).toBeEnabled()
  })
  it('allows removing stale links but does not allow new inactive targets', async () => {
    vi.mocked(fetchQboCustomers).mockResolvedValue({ ...data, clients: [{ ...data.clients[0], active: false }], mappings: [{ clientId: 'one', qboCustomerId: 'gone' }] })
    mount(); await load()
    fireEvent.click(button('Change customer for Client One'))
    expect(screen.getByText(/This PBJ client is inactive/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Customer Two' })).not.toBeInTheDocument()
    fireEvent.click(button('Remove link'))
    fireEvent.click(screen.getByRole('button', { name: 'Save customer links' }))
    await waitFor(() => expect(saveQboCustomerMappings).toHaveBeenCalledWith([], [{ clientId: 'one', qboCustomerId: 'gone' }], 'demo', expect.any(AbortSignal)))
  })
  it('preserves loaded data on failed refresh and cancels delayed requests on unmount', async () => {
    const view = mount(); await load()
    vi.mocked(fetchQboCustomers).mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh customer links' }))
    await screen.findByRole('alert')
    expect(findClient()).toBeVisible()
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
