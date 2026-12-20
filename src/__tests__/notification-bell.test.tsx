import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotificationBell } from '../components/NotificationBell'
import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  markAllNotificationsReadRequest,
} from '../lib/api'

vi.mock('../AppContext', () => ({
  useAppContext: () => ({ previewUserId: null, dataSyncState: 'synced' }),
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
