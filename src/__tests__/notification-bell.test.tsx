import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotificationBell } from '../components/NotificationBell'
import { NotificationsPage } from '../pages/NotificationsPage'
import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  markAllNotificationsReadRequest,
} from '../lib/api'

const context = vi.hoisted(() => ({ previewUserId: null as string | null, dataSyncState: 'synced' }))
vi.mock('../AppContext', () => ({
  useAppContext: () => context,
}))
vi.mock('../components/EmailNotificationPrefs', () => ({
  EmailNotificationPrefsSection: () => null,
}))

vi.mock('../lib/api', () => ({
  fetchNotifications: vi.fn(),
  fetchUnreadNotificationCount: vi.fn(),
  markNotificationReadRequest: vi.fn(),
  markAllNotificationsReadRequest: vi.fn(),
}))

const entry = {
  id: 'notice-1',
  userId: 'staff-1',
  message: 'Sample notification about a long task with several steps to review.',
  createdAt: '2026-12-01T12:00:00Z',
  event: 'task-assigned',
  readAt: null,
  link: '/checklists',
  payload: {},
}

function LocationProbe() {
  const location = useLocation()
  return <output>{location.pathname}{location.hash}</output>
}

function renderBell() {
  return render(<MemoryRouter><NotificationBell /><LocationProbe /></MemoryRouter>)
}

beforeEach(() => {
  vi.resetAllMocks()
  context.previewUserId = null
  vi.mocked(fetchNotifications).mockResolvedValue({ entries: [entry] })
  vi.mocked(fetchUnreadNotificationCount).mockResolvedValue({ count: 1 })
  vi.mocked(markAllNotificationsReadRequest).mockResolvedValue({ updated: 1 })
})

describe('NotificationBell', () => {
  it('opens the panel with its unread count and returns focus to the bell on Escape', async () => {
    renderBell()
    const bell = await screen.findByRole('button', { name: 'Notifications (1 unread)' })
    expect(bell).toHaveAttribute('aria-expanded', 'false')
    bell.focus()
    fireEvent.click(bell)
    const panel = screen.getByRole('dialog', { name: 'Notifications' })
    expect(bell).toHaveAttribute('aria-expanded', 'true')
    expect(bell).toHaveAttribute('aria-controls', panel.id)
    const notice = await within(panel).findByRole('button', { name: /Sample notification/ })
    notice.focus()
    fireEvent.keyDown(notice, { key: 'Escape' })
    expect(panel).not.toBeInTheDocument()
    expect(bell).toHaveFocus()
    expect(bell).toHaveAttribute('aria-expanded', 'false')
  })

  it('can mark all read and open either notifications page from the footer', async () => {
    renderBell()
    const bell = await screen.findByRole('button', { name: 'Notifications (1 unread)' })
    fireEvent.click(bell)
    await screen.findByText(entry.message)
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }))
    await waitFor(() => expect(bell).toHaveAccessibleName('Notifications'))
    expect(screen.getByRole('button', { name: 'Mark all as read' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Email preferences' }))
    expect(screen.getByText('/notifications#email-prefs')).toBeInTheDocument()
    expect(bell).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(bell)
    fireEvent.click(screen.getByRole('button', { name: 'View all' }))
    expect(screen.getByText('/notifications')).toBeInTheDocument()
  })
})

describe('notification list failures', () => {
  it('shows the load error despite an unread badge, and an empty message only after retry succeeds', async () => {
    vi.mocked(fetchNotifications)
      .mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValueOnce({ entries: [] })
    renderBell()
    const bell = await screen.findByRole('button', { name: 'Notifications (1 unread)' })
    fireEvent.click(bell)
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load notifications.")
    expect(screen.queryByText(/all caught up/)).toBeNull()
    expect(bell).toHaveAccessibleName('Notifications (1 unread)')
    const retry = screen.getByRole('button', { name: 'Retry' })
    retry.focus()
    fireEvent.click(retry)
    expect(await screen.findByText(/all caught up/)).toBeInTheDocument()
    expect(bell).toHaveFocus()
    fireEvent.keyDown(bell, { key: 'Escape' })
    expect(bell).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('retains the last successful notification list and its check time after refresh fails', async () => {
    vi.mocked(fetchNotifications)
      .mockResolvedValueOnce({ entries: [entry] })
      .mockRejectedValueOnce(new Error('Service unavailable'))
    renderBell()
    const bell = await screen.findByRole('button', { name: 'Notifications (1 unread)' })
    fireEvent.click(bell)
    await screen.findByText(entry.message)
    fireEvent.click(bell)
    fireEvent.click(bell)
    await screen.findByRole('alert')
    expect(screen.getByText(entry.message)).toBeInTheDocument()
    expect(screen.getByText(/Showing notifications last checked/)).toBeInTheDocument()
  })

  it('clears the older inbox and badge when switching preview identity, even on failure', async () => {
    const { rerender } = renderBell()
    const bell = await screen.findByRole('button', { name: 'Notifications (1 unread)' })
    fireEvent.click(bell)
    await screen.findByText(entry.message)
    context.previewUserId = 'staff-2'
    vi.mocked(fetchNotifications).mockRejectedValue(new Error('Service unavailable'))
    vi.mocked(fetchUnreadNotificationCount).mockRejectedValue(new Error('Service unavailable'))
    rerender(<MemoryRouter><NotificationBell /><LocationProbe /></MemoryRouter>)
    const newBell = await screen.findByRole('button', { name: 'Notifications' })
    expect(newBell).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(newBell)
    await screen.findByRole('alert')
    expect(screen.queryByText(entry.message)).toBeNull()
    expect(screen.queryByText(/Showing notifications last checked/)).toBeNull()
  })
})

describe('NotificationsPage load failures', () => {
  it('shows Retry after an initial failure, then shows the genuine empty result', async () => {
    vi.mocked(fetchNotifications)
      .mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValueOnce({ entries: [] })
    render(<MemoryRouter><NotificationsPage /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load notifications.")
    expect(screen.queryByText(/No notifications to show/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No notifications to show.')).toBeInTheDocument()
  })

  it('retains earlier same-filter results after load more fails, then retries the expanded request', async () => {
    const entries = Array.from({ length: 50 }, (_, i) => ({ ...entry, id: String(i), message: 'Alert ' + i }))
    vi.mocked(fetchNotifications)
      .mockResolvedValueOnce({ entries })
      .mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValueOnce({ entries: [...entries, { ...entry, id: '51', message: 'Older alert' }] })
    render(<MemoryRouter><NotificationsPage /></MemoryRouter>)
    await screen.findByText('Alert 0')
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByRole('alert')
    expect(screen.getByText('Alert 0')).toBeInTheDocument()
    expect(screen.getByText(/Showing notifications last checked/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Older alert')).toBeInTheDocument()
    expect(fetchNotifications).toHaveBeenLastCalledWith({ limit: 100, unreadOnly: false }, expect.any(AbortSignal))
  })

  it('never presents results from another filter or preview identity as stale inbox entries', async () => {
    const { rerender } = render(<MemoryRouter><NotificationsPage /></MemoryRouter>)
    await screen.findByText(entry.message)
    vi.mocked(fetchNotifications)
      .mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValueOnce({ entries: [] })
      .mockRejectedValueOnce(new Error('Service unavailable'))
    fireEvent.click(screen.getByRole('button', { name: 'Unread' }))
    await screen.findByRole('alert')
    expect(screen.queryByText(entry.message)).toBeNull()
    expect(screen.queryByText(/Showing notifications last checked/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No notifications to show.')).toBeInTheDocument()
    context.previewUserId = 'staff-2'
    rerender(<MemoryRouter><NotificationsPage /></MemoryRouter>)
    await screen.findByRole('alert')
    expect(screen.queryByText('No notifications to show.')).toBeNull()
  })
})
