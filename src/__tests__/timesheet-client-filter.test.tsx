import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import type { AppContextValue } from '../AppContext'
import type { TimeEntry } from '../lib/types'
import { TimesheetPage } from '../pages/TimesheetPage'

let context: AppContextValue
vi.mock('../AppContext', () => ({ useAppContext: () => context }))

const split: TimeEntry = {
  id: 'cooper-slice',
  date: '2026-08-11',
  employeeId: 'allison',
  clientId: 'cooper',
  minutes: 20,
  description: 'Cooper reconciliation',
  billable: true,
  approvalStatus: 'pending',
  entryMethod: 'timer',
  groupId: 'shared-block',
  groupAllocation: 'custom',
  sessions: [{ startAt: '2026-08-11T13:00:00Z', endAt: '2026-08-11T14:00:00Z' }],
}

const entries: TimeEntry[] = [
  split,
  { ...split, id: 'other-slice', clientId: 'other', minutes: 40, description: 'Other work' },
  { ...split, id: 'future', date: '2026-08-18', minutes: 50, description: 'Next week Cooper' },
  { ...split, id: 'brittany', employeeId: 'brittany', clientId: 'owner-only', description: 'Owner work' },
]

function mount(role: AppContextValue['role'], previewMode = false) {
  context = {
    data: {
      employees: [{ id: 'allison', name: 'Allison' }, { id: 'brittany', name: 'Brittany' }],
      clients: [
        { id: 'cooper', name: 'Cooper & Cooper', active: false },
        { id: 'other', name: 'Second Client' },
        { id: 'owner-only', name: 'Owner Client' },
      ],
      checklists: [],
      timeEntries: entries,
    },
    role,
    activeEmployeeId: role === 'owner' ? 'brittany' : 'allison',
    previewMode,
    visibleEntries: entries,
    reportPeriod: { preset: 'custom', from: '2026-08-09', to: '2026-08-15' },
    setReportPeriod: vi.fn(),
    submitWeeklyTimesheet: vi.fn().mockResolvedValue(undefined),
  } as unknown as AppContextValue

  return render(<TimesheetPage />)
}

const getClient = () => screen.getByRole('combobox', { name: 'Client' })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-08-19T12:00:00'))
})

afterEach(() => vi.useRealTimers())

describe('Timesheet client filter', () => {
  it('searches clients for the viewed employee and totals only matching split allocations', () => {
    mount('owner')
    const employee = screen.getByRole('combobox', { name: 'Team member' })
    fireEvent.change(employee, { target: { value: 'allison' } })
    expect(within(getClient()).queryByRole('option', { name: 'Owner Client' })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search clients' }), { target: { value: '  COOpeR ' } })
    expect(within(getClient()).queryByRole('option', { name: 'Second Client' })).toBeNull()
    fireEvent.change(getClient(), { target: { value: 'cooper' } })
    expect(screen.getByRole('status')).toHaveTextContent('Client total20m')
    expect(screen.getAllByText('20m')).toHaveLength(3)
    expect(screen.getByText('Cooper reconciliation')).toBeInTheDocument()
    expect(screen.queryByText('Next week Cooper')).toBeNull()
    expect(screen.queryByText('Other work')).toBeNull()
    expect(screen.getByText('1h logged across the full week')).toBeInTheDocument()

    fireEvent.change(getClient(), { target: { value: '' } })
    expect(screen.getByText('Other work')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Week total1h')
    fireEvent.change(employee, { target: { value: 'brittany' } })
    expect(within(getClient()).queryByRole('option', { name: 'Cooper & Cooper' })).toBeNull()
  })

  it('keeps a client selected across period changes and explains when no time matched', () => {
    const { rerender } = mount('employee')
    fireEvent.change(getClient(), { target: { value: 'cooper' } })
    context = { ...context, reportPeriod: { preset: 'custom', from: '2026-08-17', to: '2026-08-31' } }
    rerender(<TimesheetPage />)
    expect(getClient()).toHaveValue('cooper')
    expect(screen.getByRole('status')).toHaveTextContent('Client total50m')
    expect(screen.getByText('Next week Cooper')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit timesheet' })).toBeNull()

    context = { ...context, reportPeriod: { preset: 'custom', from: '2026-09-01', to: '2026-09-30' } }
    rerender(<TimesheetPage />)
    expect(getClient()).toHaveValue('cooper')
    expect(screen.getByText('No time logged for Allison on Cooper & Cooper in this period.')).toBeInTheDocument()
  })

  it('opens the oldest owed week directly from a multi-week range', () => {
    const { rerender } = mount('employee')
    context = { ...context, reportPeriod: { preset: 'custom', from: '2026-08-01', to: '2026-08-31' } }
    rerender(<TimesheetPage />)
    fireEvent.click(screen.getByRole('button', { name: /Open week to submit/ }))
    expect(context.setReportPeriod).toHaveBeenCalledWith({ preset: 'custom', from: '2026-08-09', to: '2026-08-15' })
    expect(context.submitWeeklyTimesheet).not.toHaveBeenCalled()
  })

  it('offers the current week in a multi-week staff preview', () => {
    const { rerender } = mount('employee', true)
    context = { ...context, reportPeriod: { preset: 'custom', from: '2026-08-01', to: '2026-08-31' } }
    rerender(<TimesheetPage />)
    expect(screen.queryByRole('button', { name: /Open week to submit/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open this week' }))
    expect(context.setReportPeriod).toHaveBeenCalledWith({ preset: 'week', from: '2026-08-16', to: '2026-08-22' })
  })

  it('offers the full week for staff submission with a client selected', () => {
    mount('employee')
    expect(screen.queryByRole('combobox', { name: 'Team member' })).toBeNull()
    expect(within(getClient()).queryByRole('option', { name: 'Owner Client' })).toBeNull()
    fireEvent.change(getClient(), { target: { value: 'cooper' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit timesheet' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent(/Submitting week of.*1h logged/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit this week' }))
    expect(context.submitWeeklyTimesheet).toHaveBeenCalledWith('2026-08-09')
  })

  it('keeps the client list scoped and submission disabled in staff preview', () => {
    mount('employee', true)
    expect(screen.queryByRole('combobox', { name: 'Team member' })).toBeNull()
    expect(within(getClient()).queryByRole('option', { name: 'Owner Client' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Submit timesheet' })).toBeDisabled()
  })
})
